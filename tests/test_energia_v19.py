"""Regressão: composição fiscal e energia reativa (64 PDFs, 97 registros)."""
from __future__ import annotations
from collections import Counter
from pathlib import Path
from zipfile import ZipFile
import sys
import unittest
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from sincronizar_energia import parse_pdf_records
from copel_itens import extract_breakdown

class TestComposicaoFatura(unittest.TestCase):
    def test_64_pdfs_61_faturas_conciliadas(self):
        source=Path('/mnt/data/Contas Copel.zip')
        if not source.exists():self.skipTest('Acervo local indisponível')
        records=[]
        with ZipFile(source) as files:
            names=[n for n in files.namelist() if n.lower().endswith('.pdf')]
            self.assertEqual(len(names),64)
            for name in names:
                records.extend(parse_pdf_records(files.read(name)))
        self.assertEqual(len(records),97)
        singles=[r for r in records if r.get('tipo_documento')=='fatura_individual']
        self.assertEqual(len(singles),61)
        self.assertEqual(sum(r['conciliacao_itens_fatura']['estado']=='conciliado' for r in singles),61)
        self.assertEqual(sum(r['conciliacao_itens_fatura']['diferenca_centavos']!=0 for r in singles),0)
        self.assertEqual(sum(r.get('status')!='ok' for r in singles),0)
        historic=[r for r in records if r.get('tipo_documento')=='historico_faturamento']
        self.assertEqual(len(historic),36)
        self.assertTrue(all(r['itens_fatura'] is None for r in historic))
        latest=[r for r in singles if r['mes_consumo']=='2026-10']
        self.assertEqual(len(latest),1)
        bill=latest[0]
        self.assertEqual(bill['valor_centavos'],3997396)
        self.assertEqual(bill['energia_reativa_indutiva_kvarh'],3927)
        self.assertEqual(bill['energia_reativa_excedente_fora_ponta_kvarh'],51)
        self.assertEqual(bill['energia_reativa_excedente_ponta_kvarh'],0)
        self.assertEqual(len(bill['itens_fatura']),21)
        self.assertEqual(sum(x['valor_centavos'] for x in bill['itens_fatura']),3997396)

if __name__=='__main__':unittest.main()
