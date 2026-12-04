"""Itens monetários e medições de energia reativa da Copel.

Os lançamentos são coletados da tabela fiscal no PDF, por páginas, mantendo
quantidade, unidade, preço unitário e valor da linha, inclusive sinal negativo.
Não confunde itens da tabela fiscal com extratos de medições repetidos.
"""
import re
import fitz
from decimal import Decimal
from copel_auditoria import normalize, decimal_pt, NUMBER

_FISCAL = re.compile(r'(?m)^\s*(?P<name>[A-Z][A-Z0-9 .()/+%-]*?)\s+(?P<unit>KWH|KW|KVARH|KVAR)\s+(?P<qty>'+NUMBER+r')\s+(?P<price>'+NUMBER+r')\s+(?P<amount>'+NUMBER+r')(?=\s|$)')
_TAX = re.compile(r'(?m)^\s*(?P<name>(?:EST\.)?IMP\.RET\.\s*[A-Z]+\s*\([^\n]+?%\))\s+(?P<amount>'+NUMBER+r')(?=\s|$)')
_MISC = re.compile(r'(?m)^\s*(?P<name>CONT(?:RIBUICAO)?\s+ILUMIN(?:ACAO)?\s+PUBLICA(?:\s+MUNICIPIO)?|COSIP|CIP)\s+(?P<amount>'+NUMBER+r')(?=\s|$)')
_OTHER = re.compile(r'(?m)^\s*(?P<name>[A-Z][A-Z0-9 .()/+%-]*?)\s+(?P<amount>-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?=\s|$)')
_TOTAL = re.compile(r'(?m)^\s*TOTAL\s+('+NUMBER+r')(?=\s|$)')


def _measure_from_technical(pages, label):
    """Terceiro número de linha técnica: leitura anterior, atual, medida."""
    rx=re.compile(r'(?m)^\s*'+label+r'\s+\d+\s+\d+\s+('+NUMBER+r')(?=\s|$)')
    found=[]
    for page in pages:
        for m in rx.finditer(normalize(page)):
            x=decimal_pt(m.group(1))
            if x is not None and x>=0:found.append(float(x))
    distinct=set(found)
    return found[0] if len(distinct)==1 else None


def extract_legacy_items(doc, target_centavos=None):
    """Primeira página do layout legado: itens fiscais e retenções, sem TE/TUSD."""
    if not doc:
        return [], {'estado':'nao_disponivel', 'diferenca_centavos':None}
    page=doc[0]
    words=[w for w in page.get_text('words') if 20<=w[0]<page.rect.width*.79
           and 195<=w[1]<410 and 0<(w[3]-w[1])<18]
    groups=[]
    for w in sorted(words,key=lambda w:(w[1],w[0])):
        if groups and abs(groups[-1][0]-w[1])<2:
            groups[-1][1].append(w)
        else:groups.append([w[1],[w]])
    section=normalize('\n'.join(' '.join(w[4] for w in sorted(g,key=lambda w:w[0])) for _,g in groups))
    items=[]
    for raw in section.splitlines():
        line=raw.strip()
        if not line:continue
        m=_FISCAL.fullmatch(line)
        if m:
            qty,price,amount=(decimal_pt(m.group(x)) for x in ('qty','price','amount'))
            if None in (qty,price,amount):continue
            items.append({'descricao':m.group('name'), 'unidade':m.group('unit'),
                'quantidade':float(qty),'preco_unitario_reais':float(price),
                'valor_reais':float(amount),'valor_centavos':int(amount*100),
                'natureza':'energia_ou_demanda','pagina':1})
            continue
        m=_TAX.match(line) or _MISC.match(line)
        if m:
            amount=decimal_pt(m.group('amount'))
            if amount is not None:
                items.append({'descricao':m.group('name'),'unidade':None,'quantidade':None,'preco_unitario_reais':None,
                    'valor_reais':float(amount),'valor_centavos':int(amount*100),
                    'natureza':'retencao' if 'IMP.RET.' in m.group('name') else 'encargo','pagina':1})
            continue
        m=re.match(r'^((?:ENERGIA CONS|ADICIONAL BAND)[A-Z0-9 .]+?)\s+(KWH)\s+('+NUMBER+r')\s*$',line)
        if m:
            amount=decimal_pt(m.group(3))
            if amount is not None:
                items.append({'descricao':m.group(1),'unidade':m.group(2),'quantidade':None,
                    'preco_unitario_reais':None,'valor_reais':float(amount),
                    'valor_centavos':int(amount*100),'natureza':'bandeira_tarifaria','pagina':1})
            continue
        m=re.match(r'^(SERVICO [A-Z .]+?)\s+('+NUMBER+r')\s+('+NUMBER+r')\s+('+NUMBER+r')$',line)
        if m:
            qty,price,amount=(decimal_pt(m.group(i)) for i in (2,3,4))
            if None not in (qty,price,amount):
                items.append({'descricao':m.group(1),'unidade':None,'quantidade':float(qty),
                    'preco_unitario_reais':float(price),'valor_reais':float(amount),
                    'valor_centavos':int(amount*100),'natureza':'servico','pagina':1})
            continue
        # Outras rubricas (vistoria, ajuste, multa etc.) são valores sem
        # quantidade e preço unitário impressos, não inferências.
        m=_OTHER.match(line)
        if m and not any(u in m.group('name') for u in (' KWH', ' KW ', ' KVAR', 'VALOR TOTAL', 'DESCRICAO')):
            amount=decimal_pt(m.group('amount'))
            if amount is not None:
                items.append({'descricao':m.group('name'),'unidade':None,'quantidade':None,
                  'preco_unitario_reais':None,'valor_reais':float(amount),
                  'valor_centavos':int(amount*100),'natureza':'ajuste_ou_encargo','pagina':1})
    c={'estado':'sem_total_fiscal','quantidade_itens':len(items),'diferenca_centavos':None}
    if items and target_centavos is not None:
        diff=target_centavos-sum(i['valor_centavos'] for i in items)
        c={'estado':'conciliado' if diff==0 else 'divergente', 'quantidade_itens':len(items),
           'total_fatura_centavos':target_centavos,
           'soma_itens_centavos':target_centavos-diff,'diferenca_centavos':diff}
    return items,c


def extract_breakdown(pdf_bytes, layout, target_centavos=None):
    result={'itens_fatura': [],'conciliacao_itens_fatura': {'estado':'nao_disponivel', 'diferenca_centavos':None}}
    for k in ('energia_reativa_indutiva_kvarh','energia_reativa_excedente_fora_ponta_kvarh','energia_reativa_excedente_ponta_kvarh'):
        result[k]=None
    with fitz.open(stream=pdf_bytes,filetype='pdf') as doc:
        page_texts=[p.get_text(sort=True) for p in doc]
        result['energia_reativa_indutiva_kvarh']=_measure_from_technical(page_texts,r'ENER\.\s*REAT\.\s*INDUTIVA')
        result['energia_reativa_excedente_fora_ponta_kvarh']=_measure_from_technical(page_texts,r'ENERGIA\s+REAT\s+EXCED\s+TE\s+F\s+PONTA')
        result['energia_reativa_excedente_ponta_kvarh']=_measure_from_technical(page_texts,r'ENERGIA\s+REAT\s+EXC\s+PONTA')
        if layout!='danf3e':
            if layout=='fatura_legada':
                result['itens_fatura'],result['conciliacao_itens_fatura']=extract_legacy_items(doc,target_centavos)
            return result
        fiscal_totals=[]
        seen_pages=[]
        for page_index,page in enumerate(doc):
            # A tabela da esquerda termina em TOTAL; colunas da direita são
            # tributos informativos e não representam outros lançamentos.
            totals=[r for r in page.search_for('TOTAL') if r.x0 < 100 and r.y0>180]
            if not totals:
                continue
            end_y=min(r.y1 for r in totals)+4
            # Reconstituir linhas por coordenadas dos tokens evita que a
            # marca-d'agua grande "Segunda Via" se intercale com "COFINS".
            fiscal_words=[w for w in page.get_text('words')
                if 35<=w[0]<page.rect.width*.55 and 180<=w[1]<end_y
                and 0<(w[3]-w[1])<17 and (w[2]-w[0])<200]
            groups=[]
            for w in sorted(fiscal_words,key=lambda w:(w[1],w[0])):
                if groups and abs(groups[-1][0]-w[1])<1.8:
                    groups[-1][1].append(w)
                else:
                    groups.append([w[1],[w]])
            lines=[' '.join(w[4] for w in sorted(group,key=lambda w:w[0]))
                   for _,group in groups]
            segment=normalize('\n'.join(lines))
            total=_TOTAL.search(segment)
            if total:
                fiscal_totals.append(decimal_pt(total.group(1)))
            matched_spans=[]
            for kind,regex in (('energia_ou_demanda',_FISCAL),('retencao_ou_estorno',_TAX),('encargo',_MISC),('outro_lancamento',_OTHER)):
                for m in regex.finditer(segment):
                    # Um lançamento só entra uma vez: a regra genérica é
                    # aplicada apenas a linhas que nenhuma regra anterior capturou.
                    if any(m.start()==a and m.end()<=b for a,b in matched_spans):continue
                    gd=m.groupdict()
                    name=gd['name'].strip()
                    if kind=='outro_lancamento' and (' KWH ' in name or ' KW ' in name or name=='TOTAL'):
                        continue
                    amount=decimal_pt(gd['amount'])
                    if amount is None:continue
                    item={'descricao':name,'unidade':gd.get('unit'),'quantidade':None,'preco_unitario_reais':None,
                          'valor_reais':float(amount),'valor_centavos':int(amount*100),'pagina':page_index+1}
                    if kind=='energia_ou_demanda':
                        item['quantidade']=float(decimal_pt(gd['qty']))
                        item['preco_unitario_reais']=float(decimal_pt(gd['price']))
                    if kind=='retencao_ou_estorno':
                        item['natureza']='estorno_retencao' if name.startswith('EST.') else 'retencao'
                    elif kind=='encargo':item['natureza']='encargo'
                    elif kind=='outro_lancamento':item['natureza']='ajuste_ou_encargo'
                    elif amount<0:item['natureza']='credito'
                    elif name.startswith('DEMANDA'):item['natureza']='demanda'
                    elif 'REAT' in name:item['natureza']='energia_reativa_excedente'
                    else:item['natureza']='energia'
                    result['itens_fatura'].append(item)
                    matched_spans.append((m.start(),m.end()))
        rows=result['itens_fatura']
        if rows and fiscal_totals and len(set(fiscal_totals))==1:
            expected=int(fiscal_totals[0]*100)
            diff=expected-sum(r['valor_centavos'] for r in rows)
            result['conciliacao_itens_fatura']={'estado':'conciliado' if diff==0 else 'divergente',
                'total_fatura_centavos':expected, 'soma_itens_centavos':expected-diff, 'diferenca_centavos':diff,
                'quantidade_itens':len(rows)}
        elif rows:
            result['conciliacao_itens_fatura']={'estado':'sem_total_fiscal', 'quantidade_itens':len(rows),'diferenca_centavos':None}
        else:
            # Fatura em formato de transição: TE/TUSD aparecem na tabela
            # legada, sem a linha de TOTAL característica da DANF3E.
            legacy, check=extract_legacy_items(doc,target_centavos)
            if legacy:
                result['itens_fatura']=legacy
                result['conciliacao_itens_fatura']=check
    return result
