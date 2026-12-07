/* Gestão de Energia — Dashboard v1.3: faturas, demanda, consumo e composição financeira (janela móvel de 60 meses)
 * DEPRO-LD / UTFPR — Sem dependências externas, sem credenciais, sem WebDAV no navegador.
 * Fonte: data/energia.json, preenchido pela sincronização Copel v1.9.
 * Integração não invasiva: gráficos históricos e duas pizzas financeiras na aba #energy. Sem indicadores-resumo ou tabela de 60 meses.
 */
(() => {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const WINDOW_MONTHS = 60;
  const MONTH_WIDTH = 63;
  const PLOT_TOP = 58;
  const PLOT_HEIGHT = 252;
  const PLOT_BOTTOM = PLOT_TOP + PLOT_HEIGHT;
  const MARGIN_LEFT = 84;
  const MARGIN_RIGHT = 40;
  const SVG_HEIGHT = 386;
  const ID = 'en-invoice-dashboard';
  const GREEN = '#248a55'; // Consumo na ponta
  const RED = '#d14646';   // Consumo fora de ponta
  const CONTRACT = '#187d93';
  const fmtMoney = cents => (cents / 100).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
  const fmtShort = cents => (cents / 100000).toLocaleString('pt-BR', {minimumFractionDigits: 1, maximumFractionDigits: 1});
  const fmtMonth = key => `${key.slice(5, 7)}/${key.slice(2, 4)}`;
  const fmtFullMonth = key => new Date(`${key}-02T12:00:00Z`).toLocaleDateString('pt-BR', {month:'long', year:'numeric', timeZone:'UTC'});
  const fmtNumber = (value, decimals=2) => Number(value).toLocaleString('pt-BR', {minimumFractionDigits:decimals, maximumFractionDigits:decimals});
  const fmtThousand = value => (Number(value)/1000).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1});
  let latestInvoices = [];
  let selectedInvoiceMonth = null;
  let hasLoaded = false;
  let lastLoad = 0;
  let inFlight = false;

  const css = `
  #${ID}{margin:22px 0 8px;padding-top:22px;border-top:1px solid var(--border,#e3e5e8)}
  #${ID} h3{margin:0 0 7px;font-size:clamp(17px,2.2vw,22px);line-height:1.3}
  #${ID} .ed-lead{color:#606368;font-size:13px;line-height:1.5;margin:0 0 14px}
  #${ID} .ed-legend{display:flex;gap:13px 23px;flex-wrap:wrap;align-items:center;margin:9px 0 12px;font-size:13px;color:#404247}
  #${ID} .ed-key{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}
  #${ID} .ed-key-bar{height:14px;width:21px;background:#fecb29;border-radius:3px}
  #${ID} .ed-key-line{height:0;width:26px;border-top:3px solid #303744;position:relative}
  #${ID} .ed-key-line:after{content:"";position:absolute;width:8px;height:8px;border:3px solid #303744;background:#fff;border-radius:50%;top:-7px;left:9px}
  #${ID} .ed-key-average{height:0;width:28px;border-top:3px dashed #8b8e94}
  #${ID} .ed-chart-box{border:1px solid #e1e3e6;background:white;border-radius:11px;overflow:hidden}
  #${ID} .ed-chart-heading{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:11px 14px 4px}
  #${ID} .ed-chart-heading span{font-size:12px;color:#666}
  #${ID} .ed-control{border:1px solid #cbd0d5;background:#fff;color:#373435;border-radius:7px;cursor:pointer;padding:7px 10px;font:600 12px system-ui,sans-serif}
  #${ID} .ed-control:hover{background:#fff8db;border-color:#d5a928}
  #${ID} .ed-control:focus-visible{outline:3px solid #fecb29}
  #${ID} .ed-controls{display:flex;gap:7px}
  #${ID} .ed-plot-area{position:relative}
  #${ID} .ed-yaxis{position:absolute;top:0;left:0;width:77px;height:386px;background:#fff;border-right:1px solid #e1e3e6;pointer-events:none;z-index:1}
  #${ID} .ed-yaxis svg{display:block;height:386px;width:77px}
  #${ID} .ed-scroller{overflow-x:auto;overflow-y:hidden;scrollbar-color:#bbb #f4f4f4;scrollbar-width:thin;scroll-behavior:smooth;max-width:100%;outline-offset:-2px}
  #${ID} .ed-scroller:focus-visible{outline:3px solid #fecb29}
  #${ID} .ed-scroller svg{display:block;max-width:none;height:auto;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  #${ID} .ed-plot-note{font-size:12px;color:#64666c;margin:0;padding:10px 14px 14px;line-height:1.5}
  #${ID} .ed-plot-note strong{color:#373435}
  #${ID} .ed-error{border:1px solid #efc2b6;background:#fff2ed;color:#8e2915;border-radius:7px;padding:12px;margin:10px 0}
  #${ID} .ed-subsection{margin-top:29px;padding-top:26px;border-top:1px solid #e1e3e6}
  #${ID} .ed-key-contract{width:27px;height:0;border-top:3px solid ${CONTRACT}}
  #${ID} .ed-key-green{height:14px;width:21px;background:${GREEN};border-radius:3px}
  #${ID} .ed-key-red{height:14px;width:21px;background:${RED};border-radius:3px}
  #${ID} .ed-svg-tooltip:focus{outline:none}
  #${ID} .ed-svg-tooltip:focus rect.ed-highlight{stroke:#373435;stroke-width:2;fill:#f0cc4b;fill-opacity:.12}
  #${ID} .ed-pie-filter{display:flex;align-items:center;gap:11px;flex-wrap:wrap;margin:12px 0 18px}
  #${ID} .ed-pie-filter label{font-size:14px;font-weight:650;color:#373435}
  #${ID} .ed-month-select{background:white;color:#373435;border:1px solid #b9bec5;border-radius:8px;padding:9px 13px;font:600 14px system-ui,sans-serif;min-width:190px}
  #${ID} .ed-month-select:focus-visible{outline:3px solid #fecb29}
  #${ID} .ed-pie-grid{display:grid;grid-template-columns:1fr;gap:22px}
  #${ID} .ed-pie-card{border:1px solid #e1e3e6;border-radius:11px;background:#fff;overflow:hidden}
  #${ID} .ed-pie-title{padding:17px 17px 5px;font-size:17px;font-weight:700;color:#373435}
  #${ID} .ed-pie-viewport{overflow-x:auto;max-width:100%;scrollbar-color:#bbb #f4f4f4;scrollbar-width:thin}
  #${ID} .ed-pie-viewport svg{display:block;width:100%;height:auto;min-width:770px;max-width:1150px;margin:0 auto;font-family:system-ui,-apple-system,'Segoe UI',sans-serif}
  #${ID} .ed-pie-total{border-top:1px solid #eceef0;text-align:center;padding:16px 10px 19px;color:#373435;font-size:17px;font-weight:700}
  #${ID} .ed-pie-total strong{font-size:23px;color:#23272e}
  #${ID} .ed-pie-summary{margin-top:17px;padding:15px 19px;background:#f8f9fa;border:1px solid #e1e3e6;border-radius:10px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:7px 18px;align-items:center;color:#373435;font-size:15px}
  #${ID} .ed-pie-summary strong{font-size:19px}
  #${ID} .ed-pie-note{font-size:12px;color:#686b70;line-height:1.5;margin:11px 2px 0}
  #${ID} .ed-pie-empty{padding:30px 18px;color:#8e2915;font-size:14px}
  @media(max-width:650px){#${ID} .ed-control{padding:7px 8px}#${ID} .ed-pie-viewport svg{min-width:900px}#${ID} .ed-pie-total strong{font-size:19px}}
  `;

  function node(tag, className, text) {
    const el = document.createElement(tag);
    if(className) el.className = className;
    if(text != null) el.textContent = text;
    return el;
  }
  function svgNode(tag, attrs, text) {
    const el = document.createElementNS(NS, tag);
    Object.entries(attrs || {}).forEach(([k,v]) => el.setAttribute(k, String(v)));
    if(text != null) el.textContent = String(text);
    return el;
  }
  function monthKey(index) {
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    return `${year}-${String(month).padStart(2,'0')}`;
  }
  function monthIndex(key) {return Number(key.slice(0,4))*12 + Number(key.slice(5,7)) - 1;}
  function isValidMonth(key) {return typeof key === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(key);}
  // Cada competência só é considerada quando existe documento com status 'ok'.
  // Consumo por posto pode ser somado entre faturas da mesma competência; demanda
  // medida NÃO é somada entre unidades/medidores diferentes (não é aditiva).
  function validValue(raw) {
    if(raw === null || raw === undefined || raw === '') return null;
    const n=Number(raw);
    return Number.isFinite(n) && n>=0 ? n : null;
  }
  function aggregate(json) {
    const amounts = new Map(), byMonth = new Map();
    const invoices = Array.isArray(json?.faturas) ? json.faturas : [];
    for(const bill of invoices) {
      if(bill?.status !== 'ok' || bill.origem_removida || !isValidMonth(bill.mes_consumo)) continue;
      if(bill.valor_centavos == null) continue;
      const cents = Number(bill.valor_centavos);
      if(!Number.isFinite(cents) || cents < 0) continue;
      const key = bill.mes_consumo;
      amounts.set(key, (amounts.get(key) || 0) + Math.round(cents));
      if(!byMonth.has(key)) byMonth.set(key,[]);
      byMonth.get(key).push(bill);
    }
    if(!amounts.size) return null;
    const latest = [...amounts.keys()].sort().at(-1);
    const lastIdx = monthIndex(latest);
    const entries = Array.from({length:WINDOW_MONTHS},(_,i) => {
      const key = monthKey(lastIdx - WINDOW_MONTHS + 1 + i);
      const rows=byMonth.get(key)||[];
      // Há uma fatura por competência no conjunto atual. Se houver várias,
      // não escolher nem somar picos de demanda sem critério técnico.
      const single=rows.length===1 ? rows[0] : null;
      function sumConsumption(field){
        if(!rows.length)return null;
        const values=rows.map(b=>validValue(b[field]));
        return values.some(v=>v===null) ? null : values.reduce((acc,v)=>acc+v,0);
      }
      return {
        key, cents:amounts.has(key) ? amounts.get(key) : null,
        demand:single ? validValue(single.demanda_medida_kw) : null,
        contracted:single ? validValue(single.demanda_contratada_kw) : null,
        billedDemand:single ? validValue(single.demanda_faturada_kw) : null,
        ponta:sumConsumption('consumo_kwh_ponta'),
        fora:sumConsumption('consumo_kwh_fora_ponta'),
        multipleDemand:rows.length>1
      };
    });
    const present = entries.filter(e => e.cents !== null);
    const total = present.reduce((sum,e) => sum + e.cents,0);
    const average = Math.round(total / present.length);
    const demandValues=entries.map(e=>e.demand).filter(v=>v!==null);
    return {
      entries, latest, count:present.length, total, average,
      averageDemand:demandValues.length ? demandValues.reduce((sum,v)=>sum+v,0)/demandValues.length : null,
      demandCount:demandValues.length,
      consumptionCount:entries.filter(e=>e.ponta!==null && e.fora!==null).length,
      missing:entries.filter(e => e.cents === null),
      missingDemand:entries.filter(e => e.demand === null),
      missingConsumption:entries.filter(e => e.ponta===null || e.fora===null)
    };
  }

  function getAxisScale(data) {
    const greatest = Math.max(data.average,...data.entries.map(e=>e.cents || 0));
    const step = Math.max(1000000,Math.ceil(greatest / 4 / 1000000) * 1000000);
    return {step, maximum:step*4};
  }
  function drawStickyAxis(data) {
    const {step,maximum}=getAxisScale(data);
    const y = cents => PLOT_BOTTOM - (cents / maximum)*PLOT_HEIGHT;
    const svg=svgNode('svg',{width:77,height:SVG_HEIGHT,viewBox:`0 0 77 ${SVG_HEIGHT}`,role:'presentation','aria-hidden':'true'});
    svg.append(svgNode('text',{x:13,y:30,fill:'#5b5d63','font-size':15},'R$'));
    for(let i=0;i<=4;i++) {
      const cents=i*step;
      svg.append(svgNode('text',{x:72,y:y(cents)+4,'text-anchor':'end',fill:'#62666b','font-size':13},cents===0?'0':`${Math.round(cents/100000)} mil`));
    }
    return svg;
  }
  function drawChart(data) {
    const width = MARGIN_LEFT + data.entries.length * MONTH_WIDTH + MARGIN_RIGHT;
    const svg = svgNode('svg', {viewBox:`0 0 ${width} ${SVG_HEIGHT}`,width,height:SVG_HEIGHT,role:'img', 'aria-label': 'Valor bruto mensal das faturas Copel nos últimos 60 meses. Barras amarelas, linha dos valores mensais e média mensal tracejada. Períodos sem fatura não são zero.'});
    const defs = svgNode('defs');
    const gradient = svgNode('linearGradient',{id:'ed-gold-gradient',x1:'0%',y1:'0%',x2:'0%',y2:'100%'});
    gradient.append(svgNode('stop',{offset:'0%','stop-color':'#ffda52'}),svgNode('stop',{offset:'100%','stop-color':'#fecb29'}));
    defs.append(gradient); svg.append(defs);
    const {step,maximum}=getAxisScale(data);
    const y = cents => PLOT_BOTTOM - (cents / maximum)*PLOT_HEIGHT;
    svg.append(svgNode('text',{x:18,y:30,fill:'#5b5d63','font-size':15},'R$'));
    for(let i=0;i<=4;i++) {
      const cents = i * step, yy=y(cents);
      svg.append(svgNode('line',{x1:MARGIN_LEFT,y1:yy,x2:width-MARGIN_RIGHT,y2:yy,stroke:'#dfe0e2','stroke-width':1.2}));
      svg.append(svgNode('text',{x:MARGIN_LEFT-13,y:yy+4,'text-anchor':'end',fill:'#62666b','font-size':13}, cents===0?'0':`${Math.round(cents/100000)} mil`));
    }

    // Falta de PDF válido = lacuna de dados, nunca valor financeiro zero.
    data.entries.forEach((e,i) => {
      if(e.cents !== null) return;
      const x = MARGIN_LEFT + i*MONTH_WIDTH;
      svg.append(svgNode('rect',{x:x+5,y:PLOT_TOP,width:MONTH_WIDTH-10,height:PLOT_HEIGHT,fill:'#fff8e8'}));
      svg.append(svgNode('text',{x:x+MONTH_WIDTH/2,y:PLOT_TOP+20,'text-anchor':'middle',fill:'#a06c15','font-size':11},'s/d'));
    });

    data.entries.forEach((e,i) => {
      if(e.cents === null) return;
      const center = MARGIN_LEFT+i*MONTH_WIDTH + MONTH_WIDTH/2;
      const yy=y(e.cents);
      svg.append(svgNode('rect',{x:center-18,y:yy,width:36,height:Math.max(0,PLOT_BOTTOM-yy),rx:2,fill:'url(#ed-gold-gradient)'}));
    });

    const avgY=y(data.average);
    svg.append(svgNode('line',{x1:MARGIN_LEFT,y1:avgY,x2:width-MARGIN_RIGHT,y2:avgY,stroke:'#8c8e93','stroke-width':3,'stroke-dasharray':'10 8'}));

    let segment=[];
    function flush() {
      if(segment.length >= 2) svg.append(svgNode('polyline',{points:segment.join(' '),fill:'none',stroke:'#303744','stroke-width':3.2,'stroke-linecap':'round','stroke-linejoin':'round'}));
      segment=[];
    }
    data.entries.forEach((e,i) => {
      if(e.cents === null) {flush();return;}
      segment.push(`${MARGIN_LEFT+i*MONTH_WIDTH+MONTH_WIDTH/2},${y(e.cents)}`);
    });
    flush();

    data.entries.forEach((e,i) => {
      const center = MARGIN_LEFT+i*MONTH_WIDTH+MONTH_WIDTH/2;
      if(e.cents !== null) {
        const yy=y(e.cents);
        const group=svgNode('g',{class:'ed-svg-tooltip',tabindex:0,role:'group','aria-label':`${fmtFullMonth(e.key)}: ${fmtMoney(e.cents)}`});
        group.append(svgNode('rect',{class:'ed-highlight',x:center-27,y:PLOT_TOP,width:54,height:PLOT_HEIGHT,fill:'transparent'}));
        group.append(svgNode('circle',{cx:center,cy:yy,r:6.8,fill:'#fff',stroke:'#303744','stroke-width':3}));
        // Um número em cada competência, como no gráfico fornecido pelo usuário.
        group.append(svgNode('text',{x:center,y:Math.max(24,yy-16),'text-anchor':'middle',fill:'#222','font-size':12.5,'font-weight':650},fmtShort(e.cents)));
        group.append(svgNode('title',{},`${fmtFullMonth(e.key)} — ${fmtMoney(e.cents)}`));
        svg.append(group);
      }
      const label=svgNode('text',{x:center,y:PLOT_BOTTOM+29,'text-anchor':'end',transform:`rotate(-45 ${center} ${PLOT_BOTTOM+29})`,fill:e.cents===null?'#9f6e1e':'#44474e','font-size':12.5},fmtMonth(e.key));
      svg.append(label);
    });
    svg.append(svgNode('text',{x:MARGIN_LEFT+data.entries.length*MONTH_WIDTH/2,y:SVG_HEIGHT-10,'text-anchor':'middle',fill:'#53575c','font-size':14},'Mês de consumo (data da leitura)'));
    return svg;
  }

  // Dois gráficos adicionais compartilham a mesma competência (60 meses) e
  // a mesma origem publicada; o consumo NÃO é derivado do total da fatura.
  function metricScale(data,kind) {
    const numbers=kind==='demand'
      ? data.entries.flatMap(e=>[e.demand,e.contracted])
      : data.entries.flatMap(e=>[e.ponta,e.fora]);
    if(kind==='demand' && data.averageDemand!==null)numbers.push(data.averageDemand);
    const peak=Math.max(0,...numbers.filter(v=>v!==null));
    const base=kind==='demand'?25:5000;
    const step=Math.max(base,Math.ceil(peak/4/base)*base);
    return {step,maximum:step*4};
  }
  function metricAxis(data,kind) {
    const {step,maximum}=metricScale(data,kind);
    const y = value=>PLOT_BOTTOM-(value/maximum)*PLOT_HEIGHT;
    const unit=kind==='demand'?'kW':'kWh';
    const svg=svgNode('svg',{width:77,height:SVG_HEIGHT,viewBox:`0 0 77 ${SVG_HEIGHT}`,role:'presentation','aria-hidden':'true'});
    svg.append(svgNode('text',{x:10,y:30,fill:'#5b5d63','font-size':15},unit));
    for(let i=0;i<=4;i++) {
      const value=i*step;
      const label=kind==='demand'?fmtNumber(value,0):(value===0?'0':`${fmtNumber(value/1000,0)} mil`);
      svg.append(svgNode('text',{x:72,y:y(value)+4,'text-anchor':'end',fill:'#62666b','font-size':13},label));
    }
    return svg;
  }
  function metricFrame(data,kind) {
    const width=MARGIN_LEFT+data.entries.length*MONTH_WIDTH+MARGIN_RIGHT;
    const unit=kind==='demand'?'kW':'kWh';
    const description=kind==='demand'
      ? 'Demanda medida em barras amarelas e linha escura; demanda contratada em linha azul; média da demanda medida tracejada. Valores em kW.'
      : 'Consumo de ponta em barras verdes e consumo fora de ponta em barras vermelhas. Valores em kWh. Não há soma dos postos.';
    const svg=svgNode('svg',{viewBox:`0 0 ${width} ${SVG_HEIGHT}`,width,height:SVG_HEIGHT,role:'img','aria-label':description});
    const {step,maximum}=metricScale(data,kind);
    const y = value=>PLOT_BOTTOM-(value/maximum)*PLOT_HEIGHT;
    svg.append(svgNode('text',{x:18,y:30,fill:'#5b5d63','font-size':15},unit));
    for(let i=0;i<=4;i++) {
      const val=i*step, yy=y(val);
      svg.append(svgNode('line',{x1:MARGIN_LEFT,y1:yy,x2:width-MARGIN_RIGHT,y2:yy,stroke:'#dfe0e2','stroke-width':1.2}));
      const label=kind==='demand'?fmtNumber(val,0):(val===0?'0':`${fmtNumber(val/1000,0)} mil`);
      svg.append(svgNode('text',{x:MARGIN_LEFT-13,y:yy+4,'text-anchor':'end',fill:'#62666b','font-size':13},label));
    }
    const missing=e=>kind==='demand'?e.demand===null:(e.ponta===null || e.fora===null);
    data.entries.forEach((e,i)=>{
      if(!missing(e))return;
      const x=MARGIN_LEFT+i*MONTH_WIDTH;
      svg.append(svgNode('rect',{x:x+5,y:PLOT_TOP,width:MONTH_WIDTH-10,height:PLOT_HEIGHT,fill:'#fff8e8'}));
      svg.append(svgNode('text',{x:x+MONTH_WIDTH/2,y:PLOT_TOP+20,'text-anchor':'middle',fill:'#a06c15','font-size':11},'s/d'));
    });
    function drawLine(valueOf,color,widthPx,opts={}) {
      let segment=[];
      function flush() {
        if(segment.length>=2)svg.append(svgNode('polyline',{
          points:segment.join(' '),fill:'none',stroke:color,'stroke-width':widthPx,
          'stroke-linecap':'round','stroke-linejoin':'round',
          ...(opts.dash?{'stroke-dasharray':opts.dash}:{})
        }));
        segment=[];
      }
      data.entries.forEach((e,i)=>{
        const val=valueOf(e);
        if(val===null || missing(e)){flush();return;}
        segment.push(`${MARGIN_LEFT+i*MONTH_WIDTH+MONTH_WIDTH/2},${y(val)}`);
      });
      flush();
    }
    if(kind==='demand') {
      // Barras amarelas da demanda efetivamente medida.
      data.entries.forEach((e,i)=>{
        if(e.demand===null)return;
        const x=MARGIN_LEFT+i*MONTH_WIDTH+MONTH_WIDTH/2, yy=y(e.demand);
        svg.append(svgNode('rect',{x:x-18,y:yy,width:36,height:PLOT_BOTTOM-yy,rx:2,fill:'#fecb29'}));
      });
      // Linha contratada permite identificar a folga contratual e mudanças de contrato.
      drawLine(e=>e.contracted,CONTRACT,2.5);
      if(data.averageDemand!==null){
        svg.append(svgNode('line',{x1:MARGIN_LEFT,y1:y(data.averageDemand),x2:width-MARGIN_RIGHT,y2:y(data.averageDemand),stroke:'#8c8e93','stroke-width':3,'stroke-dasharray':'10 8'}));
      }
      drawLine(e=>e.demand,'#303744',3.2);
      data.entries.forEach((e,i)=>{
        if(e.demand===null)return;
        const center=MARGIN_LEFT+i*MONTH_WIDTH+MONTH_WIDTH/2, yy=y(e.demand);
        const text=`${fmtFullMonth(e.key)} — demanda medida: ${fmtNumber(e.demand)} kW; contratada: ${e.contracted===null?'não identificada':fmtNumber(e.contracted)+' kW'}; faturada: ${e.billedDemand===null?'não identificada':fmtNumber(e.billedDemand)+' kW'}`;
        const g=svgNode('g',{class:'ed-svg-tooltip',tabindex:0,role:'group','aria-label':text});
        g.append(svgNode('rect',{class:'ed-highlight',x:center-27,y:PLOT_TOP,width:54,height:PLOT_HEIGHT,fill:'transparent'}));
        g.append(svgNode('circle',{cx:center,cy:yy,r:6.8,fill:'#fff',stroke:'#303744','stroke-width':3}));
        g.append(svgNode('text',{x:center,y:Math.max(24,yy-16),'text-anchor':'middle',fill:'#222','font-size':12.5,'font-weight':650},fmtNumber(e.demand,0)));
        g.append(svgNode('title',{},text));svg.append(g);
      });
    } else {
      data.entries.forEach((e,i)=>{
        if(e.ponta===null || e.fora===null)return;
        const center=MARGIN_LEFT+i*MONTH_WIDTH+MONTH_WIDTH/2;
        const label=`${fmtFullMonth(e.key)} — ponta: ${fmtNumber(e.ponta,0)} kWh; fora de ponta: ${fmtNumber(e.fora,0)} kWh`;
        const g=svgNode('g',{class:'ed-svg-tooltip',tabindex:0,role:'group','aria-label':label});
        g.append(svgNode('rect',{class:'ed-highlight',x:center-27,y:PLOT_TOP,width:54,height:PLOT_HEIGHT,fill:'transparent'}));
        [[e.ponta,center-22,GREEN],[e.fora,center+2,RED]].forEach(([value,x,color])=>{
          const yy=y(value);
          g.append(svgNode('rect',{x,y:yy,width:20,height:PLOT_BOTTOM-yy,rx:2,fill:color}));
          g.append(svgNode('text',{x:x+10,y:Math.max(24,yy-8),'text-anchor':'middle',fill:color,'font-size':11.5,'font-weight':700},fmtThousand(value)));
        });
        g.append(svgNode('title',{},label));svg.append(g);
      });
    }
    data.entries.forEach((e,i)=>{
      const center=MARGIN_LEFT+i*MONTH_WIDTH+MONTH_WIDTH/2;
      svg.append(svgNode('text',{x:center,y:PLOT_BOTTOM+29,'text-anchor':'end',transform:`rotate(-45 ${center} ${PLOT_BOTTOM+29})`,fill:missing(e)?'#9f6e1e':'#44474e','font-size':12.5},fmtMonth(e.key)));
    });
    svg.append(svgNode('text',{x:MARGIN_LEFT+data.entries.length*MONTH_WIDTH/2,y:SVG_HEIGHT-10,'text-anchor':'middle',fill:'#53575c','font-size':14},'Mês de consumo (data da leitura)'));
    return svg;
  }
  function showMetric(data,kind){
    const chart=document.querySelector(`#${ID} [data-ed="${kind}-chart"]`);
    if(!chart)return;
    const axis=document.querySelector(`#${ID} [data-ed="${kind}-yaxis"]`);
    const description=document.querySelector(`#${ID} [data-ed="${kind}-subtitle"]`);
    const note=document.querySelector(`#${ID} [data-ed="${kind}-note"]`);
    const count=kind==='demand'?data.demandCount:data.consumptionCount;
    const missing=kind==='demand'?data.missingDemand:data.missingConsumption;
    const unit=kind==='demand'?'kW':'kWh';
    description.textContent=`${fmtFullMonth(data.entries[0].key)} a ${fmtFullMonth(data.latest)} · ${count} de 60 meses com medições de ${unit}.`;
    chart.replaceChildren(metricFrame(data,kind));
    axis.replaceChildren(metricAxis(data,kind));
    const explanations=kind==='demand'
      ? 'Barras e linha: demanda medida. Linha azul: demanda contratada. Linha tracejada: média da demanda medida. Passe o cursor ou selecione cada mês para consultar também a demanda faturada.'
      : 'Cada mês tem duas barras: verde = ponta; vermelha = fora de ponta. Os valores são independentes e não substituem o consumo total publicado pela Copel. Rótulos em mil kWh.';
    note.textContent=explanations+(missing.length?` Sem medições válidas: ${missing.map(e=>fmtMonth(e.key)).join(', ')}.`:'')+' Deslize horizontalmente para ver todo o período.';
    chart.style.scrollBehavior='auto';chart.scrollLeft=chart.scrollWidth;chart.style.scrollBehavior='';
  }

  function show(data) {
    const dashboard=document.getElementById(ID);
    if(!dashboard) return;
    const subtitle=dashboard.querySelector('[data-ed="subtitle"]');
    const frame=dashboard.querySelector('[data-ed="chart"]');
    const yaxis=dashboard.querySelector('[data-ed="yaxis"]');
    const note=dashboard.querySelector('[data-ed="note"]');
    const start=data.entries[0].key;
    subtitle.textContent=`Janela móvel: ${fmtFullMonth(start)} a ${fmtFullMonth(data.latest)} · ${data.count} de 60 meses com fatura validada.`;
    frame.replaceChildren(drawChart(data));
    yaxis.replaceChildren(drawStickyAxis(data));
    showMetric(data,'demand');
    showMetric(data,'consumption');
    const missing=data.missing.map(e=>fmtFullMonth(e.key));
    note.textContent=missing.length
      ? `Média calculada somente sobre os ${data.count} meses com dados. Sem fatura validada: ${missing.join(', ')}. Meses ausentes não foram tratados como R$ 0,00. Deslize horizontalmente para consultar os 5 anos.`
      : `Média calculada sobre os 60 meses com dados. Deslize horizontalmente para consultar os 5 anos.`;
    // Após carregar, posiciona o gráfico nos meses mais recentes; demais meses ficam acessíveis pela barra horizontal.
    frame.style.scrollBehavior='auto';
    frame.scrollLeft=frame.scrollWidth;
    frame.style.scrollBehavior='';
    document.getElementById(ID).querySelector('[data-ed="error"]').hidden=true;
  }


  // O mês usado é o mês de consumo (leitura), não a competência da fatura.
  // Abatimentos são exibidos em módulo na pizza; sua natureza permanece negativa
  // para fechar a conciliação financeira. Descrições idênticas são agrupadas.
  function groupInvoiceItems(bills){
    const positive=new Map(),negative=new Map();
    let invoiceCents=0;
    for(const bill of bills){
      invoiceCents+=Math.round(Number(bill.valor_centavos)||0);
      for(const item of bill.itens_fatura){
        const cents=Number(item.valor_centavos);
        if(!Number.isSafeInteger(cents)||cents===0)continue;
        const label=String(item.descricao||'Item sem descrição').trim();
        const target=cents>0?positive:negative;
        target.set(label,(target.get(label)||0)+Math.abs(cents));
      }
    }
    // Sempre somar os valores em centavos, evitando erros de ponto flutuante.
    const totalOf=map=>[...map.values()].reduce((a,b)=>a+b,0);
    const totalPos=totalOf(positive),totalNeg=totalOf(negative);
    return {
      positive:[...positive].map(([label,cents])=>({label,cents})),
      negative:[...negative].map(([label,cents])=>({label,cents})),
      totalPos,totalNeg,invoiceCents,
      difference:totalPos-totalNeg-invoiceCents
    };
  }
  function pieColor(index){
    const colors=['#d5a700','#258b60','#cd5650','#2e7fa8','#8363a5','#d48646','#688b45','#a85c82','#5a8296','#aa7536','#6698a6','#936851'];
    return colors[index%colors.length];
  }
  function arrangePieData(items){
    // Fatias pequenas intercaladas às maiores, em vez de acumuladas em um
    // único ponto do círculo, evitando a concentração de linhas de chamada.
    const sorted=[...items].sort((a,b)=>b.cents-a.cents);
    if(sorted.length<=3)return sorted;
    const major=sorted.slice(0,Math.ceil(sorted.length/2));
    const minor=sorted.slice(Math.ceil(sorted.length/2)).reverse();
    const result=[];
    for(let i=0;i<major.length;i++){
      result.push(major[i]);
      if(i<minor.length)result.push(minor[i]);
    }
    return result;
  }
  function pieSvg(items,kind){
    const arranged=arrangePieData(items);
    const total=arranged.reduce((sum,it)=>sum+it.cents,0);
    const h=Math.max(700,Math.ceil(arranged.length/2)*48+96);
    const cx=735,cy=h/2,r=207,W=1500;
    const svg=svgNode('svg',{viewBox:`0 0 ${W} ${h}`,width:W,height:h,role:'img',
      'aria-label':`Gráfico de pizza de ${kind==='costs'?'custos':'abatimentos'} com ${items.length} itens e total de ${fmtMoney(total)}. Cada fatia possui uma referência externa.`});
    if(!total){svg.append(svgNode('text',{x:W/2,y:h/2,'text-anchor':'middle',fill:'#555','font-size':23},'Sem itens para este grupo.'));return svg;}
    let angle=-Math.PI/2;
    const segments=[];
    for(let i=0;i<arranged.length;i++){
      const item=arranged[i],sweep=(item.cents/total)*Math.PI*2;
      const start=angle,end=angle+sweep,mid=(start+end)/2;
      const x1=cx+r*Math.cos(start),y1=cy+r*Math.sin(start),x2=cx+r*Math.cos(end),y2=cy+r*Math.sin(end);
      const large=sweep>Math.PI?1:0;
      const d=`M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
      const color=pieColor(i);
      const g=svgNode('g',{tabindex:0,role:'group','aria-label':`${item.label}: ${fmtMoney(item.cents)}`});
      g.append(svgNode('path',{d,fill:color,stroke:'#fff','stroke-width':2}));
      g.append(svgNode('title',{},`${item.label}: ${fmtMoney(item.cents)}`));
      svg.append(g);
      segments.push({item,mid,x:Math.cos(mid),y:Math.sin(mid),color});
      angle=end;
    }
    const bySide={left:[],right:[]};
    for(const s of segments)(s.x<0?bySide.left:bySide.right).push(s);
    // Reposicionar os rótulos para uma coluna em cada lateral do círculo,
    // respeitando espaçamento mínimo entre linhas, sem sobreposições.
    const top=45,bottom=h-45,gap=44;
    for(const [side,list] of Object.entries(bySide)){
      list.sort((a,b)=>a.y-b.y);
      // Espaçamento proporcional às posições originais, com correção de colisão.
      const ideal=list.map(s=>cy+s.y*(r+75));
      let yy=ideal.map((value,i)=>Math.max(top+i*gap,value));
      for(let i=yy.length-1;i>=0;i--) yy[i]=Math.min(yy[i],bottom-(yy.length-1-i)*gap);
      for(let i=1;i<yy.length;i++)yy[i]=Math.max(yy[i],yy[i-1]+gap);
      list.forEach((s,i)=>{
        const ex=cx+s.x*(r+18),ey=cy+s.y*(r+18);
        const sx=cx+s.x*(r-5),sy=cy+s.y*(r-5);
        const elbowX=side==='left'?440:1030, labelX=side==='left'?420:1053;
        const ly=yy[i];
        svg.append(svgNode('polyline',{points:`${sx},${sy} ${ex},${ey} ${elbowX},${ly}`,fill:'none',stroke:s.color,'stroke-width':1.8,'stroke-linejoin':'round'}));
        svg.append(svgNode('circle',{cx:elbowX,cy:ly,r:3.3,fill:s.color}));
        const rawLabel=s.item.label;
        const displayLabel=rawLabel.length>37?rawLabel.slice(0,35)+'…':rawLabel;
        const label=svgNode('text',{x:labelX,y:ly-6,'text-anchor':side==='left'?'end':'start',fill:'#34383f','font-size':16,'font-weight':550},displayLabel);
        label.append(svgNode('title',{},rawLabel));svg.append(label);
        svg.append(svgNode('text',{x:labelX,y:ly+14,'text-anchor':side==='left'?'end':'start',fill:'#555a63','font-size':15},fmtMoney(s.item.cents)));
      });
    }
    return svg;
  }
  function updatePies(){
    const select=document.querySelector(`#${ID} [data-ed="pie-month"]`);
    const month=select?.value;
    if(!month)return;
    selectedInvoiceMonth=month;
    const bills=latestInvoices.filter(b=>b.mes_consumo===month);
    const data=groupInvoiceItems(bills);
    for(const [name,items,cents,label] of [
      ['costs',data.positive,data.totalPos,'Total de custos'],
      ['discounts',data.negative,data.totalNeg,'Total de abatimentos']]){
      const chart=document.querySelector(`#${ID} [data-ed="pie-${name}"]`);
      const total=document.querySelector(`#${ID} [data-ed="pie-${name}-total"]`);
      if(chart)chart.replaceChildren(pieSvg(items,name));
      if(total){total.replaceChildren(document.createTextNode(`${label}: `),node('strong','',fmtMoney(cents)));}
    }
    const summary=document.querySelector(`#${ID} [data-ed="pie-balance"]`);
    if(summary){
      summary.replaceChildren(node('span','','Valor final da fatura'),node('strong','',fmtMoney(data.invoiceCents)));
    }
    const note=document.querySelector(`#${ID} [data-ed="pie-note"]`);
    if(note){
      const reconciled=bills.every(b=>b.conciliacao_itens_fatura?.estado==='conciliado');
      note.textContent=`${fmtFullMonth(month)} · ${bills.length} fatura(s) · ${data.positive.length+data.negative.length} rubrica(s) distintas. `+
        (data.difference===0 && reconciled?'Conciliação: diferença de R$ 0,00.':`Conciliação: diferença de ${fmtMoney(data.difference)}. Verifique os lançamentos.`)+
        ' As fatias dos abatimentos utilizam o módulo de cada valor negativo; custos e abatimentos permanecem separados.';
    }
  }
  function showPieMonths(json){
    const select=document.querySelector(`#${ID} [data-ed="pie-month"]`);
    if(!select)return;
    const invoices=(Array.isArray(json?.faturas)?json.faturas:[]).filter(b=>
      b && b.status==='ok' && !b.origem_removida && isValidMonth(b.mes_consumo) &&
      Array.isArray(b.itens_fatura) && b.itens_fatura.length &&
      b.valor_centavos!=null && Number.isFinite(Number(b.valor_centavos)));
    latestInvoices=invoices;
    const months=[...new Set(invoices.map(b=>b.mes_consumo))].sort().reverse();
    const desired=months.includes(selectedInvoiceMonth)?selectedInvoiceMonth:months[0];
    select.replaceChildren();
    for(const key of months){
      const option=node('option','',fmtFullMonth(key));option.value=key;
      select.append(option);
    }
    if(!months.length){
      const option=node('option','','Nenhuma fatura detalhada disponível');option.value='';select.append(option);
      select.disabled=true;
      const note=document.querySelector(`#${ID} [data-ed="pie-note"]`);
      if(note)note.textContent='O arquivo ainda não contém itens_fatura; sincronize os dados Copel v1.9.';
      return;
    }
    select.disabled=false;select.value=desired;
    updatePies();
  }
  function addPieSection(parent){
    const section=node('section','ed-subsection');section.dataset.ed='pie-section';
    section.append(node('h3','','Composição financeira mensal da fatura'));
    section.append(node('p','ed-lead','Selecione o mês de consumo para visualizar individualmente cada rubrica de custo e abatimento. Os dados são extraídos do demonstrativo da Copel.'));
    const filter=node('div','ed-pie-filter');
    const label=node('label','','Mês de consumo');label.htmlFor='ed-pie-month-select';
    const select=node('select','ed-month-select');select.id='ed-pie-month-select';select.dataset.ed='pie-month';select.setAttribute('aria-label','Selecionar mês da composição financeira da fatura');
    filter.append(label,select);section.append(filter);
    select.addEventListener('change',updatePies);
    const grid=node('div','ed-pie-grid');
    for(const [name,title] of [['costs','Custos da fatura'],['discounts','Abatimentos e créditos']]){
      const card=node('div','ed-pie-card');
      card.append(node('div','ed-pie-title',title));
      const viewport=node('div','ed-pie-viewport');viewport.dataset.ed=`pie-${name}`;
      viewport.setAttribute('role','region');viewport.setAttribute('aria-label',`Gráfico de ${name==='costs'?'custos':'abatimentos'} com linhas de chamada`);
      card.append(viewport);
      const total=node('div','ed-pie-total','Aguardando dados...');total.dataset.ed=`pie-${name}-total`;card.append(total);
      grid.append(card);
    }
    section.append(grid);
    const summary=node('div','ed-pie-summary','Aguardando dados...');summary.dataset.ed='pie-balance';section.append(summary);
    const note=node('p','ed-pie-note','Aguardando atualização do arquivo energia.json.');note.dataset.ed='pie-note';section.append(note);
    parent.append(section);
  }

  function showError(message) {
    const el=document.querySelector(`#${ID} [data-ed="error"]`);
    if(!el)return;
    el.textContent=message;
    el.hidden=false;
  }
  async function refresh(force=false) {
    if(inFlight || (!force&&hasLoaded && Date.now()-lastLoad<120000))return;
    inFlight=true;
    const el=document.querySelector(`#${ID} [data-ed="subtitle"]`);
    if(el && !hasLoaded)el.textContent='Carregando os dados publicados da Copel...';
    try {
      const response=await fetch(`data/energia.json?v=${Date.now()}`,{cache:'no-store'});
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const json=await response.json();
      const data=aggregate(json);
      if(!data)throw new Error('Não foram encontradas faturas validadas com valor e mês de consumo.');
      show(data);
      showPieMonths(json);
      hasLoaded=true;
      lastLoad=Date.now();
    } catch(e) {
      showError(`Não foi possível atualizar o gráfico de valores das faturas: ${e.message}`);
      if(el&&!hasLoaded)el.textContent='Dados indisponíveis';
    } finally {inFlight=false;}
  }

  function addMetricSection(parent,kind,title,legendRows){
    const section=node('section','ed-subsection');section.dataset.ed=`${kind}-section`;
    section.append(node('h3','',title));
    const subtitle=node('p','ed-lead','Aguardando dados publicados da Copel.');subtitle.dataset.ed=`${kind}-subtitle`;section.append(subtitle);
    const legend=node('div','ed-legend');
    for(const [symbol,label] of legendRows){
      const key=node('span','ed-key');key.append(node('span',symbol),document.createTextNode(label));legend.append(key);
    }
    section.append(legend);
    const frame=node('div','ed-chart-box');
    const head=node('div','ed-chart-heading');head.append(node('span','',`${kind==='demand'?'kW':'kWh'} · 60 meses · Mês de consumo`));
    const controls=node('div','ed-controls');
    const prev=node('button','ed-control','← 12 meses'),next=node('button','ed-control','12 meses →');
    prev.type='button';next.type='button';
    prev.setAttribute('aria-label',`Voltar 12 meses no gráfico de ${kind==='demand'?'demanda':'consumo'}`);
    next.setAttribute('aria-label',`Avançar 12 meses no gráfico de ${kind==='demand'?'demanda':'consumo'}`);
    controls.append(prev,next);head.append(controls);frame.append(head);
    const area=node('div','ed-plot-area');
    const scroll=node('div','ed-scroller');scroll.dataset.ed=`${kind}-chart`;scroll.tabIndex=0;
    scroll.setAttribute('role','region');scroll.setAttribute('aria-label',`Gráfico mensal de ${kind==='demand'?'demanda':'consumo'} nos últimos 60 meses`);
    const axis=node('div','ed-yaxis');axis.dataset.ed=`${kind}-yaxis`;axis.setAttribute('aria-hidden','true');
    area.append(scroll,axis);frame.append(area);
    const note=node('p','ed-plot-note','Aguardando dados.');note.dataset.ed=`${kind}-note`;frame.append(note);
    section.append(frame);parent.append(section);
    prev.addEventListener('click',()=>scroll.scrollBy({left:-MONTH_WIDTH*12,behavior:'smooth'}));
    next.addEventListener('click',()=>scroll.scrollBy({left:MONTH_WIDTH*12,behavior:'smooth'}));
  }

  function mount() {
    const panel=document.getElementById('energy');
    if(!panel || document.getElementById(ID))return;
    const style=node('style');style.textContent=css;document.head.append(style);
    const section=node('section');section.id=ID;section.dataset.version='1.3';
    const heading=node('h3','','Valor mensal das faturas de energia elétrica');section.append(heading);
    const subtitle=node('p','ed-lead','Exibindo as 60 competências mais recentes disponíveis.');subtitle.dataset.ed='subtitle';section.append(subtitle);
    const legend=node('div','ed-legend');
    [['ed-key-bar','Valor da fatura'],['ed-key-line','Valor mensal'],['ed-key-average','Média mensal']].forEach(([symbol,label])=>{
      const item=node('span','ed-key');item.append(node('span',symbol),document.createTextNode(label));legend.append(item);
    });section.append(legend);
    const wrapper=node('div','ed-chart-box');
    const chartHead=node('div','ed-chart-heading');chartHead.append(node('span','','R$ · 60 meses · Mês de consumo'));
    const controls=node('div','ed-controls');
    const back=node('button','ed-control','← 12 meses');back.type='button';back.setAttribute('aria-label','Voltar doze meses no gráfico');
    const forward=node('button','ed-control','12 meses →');forward.type='button';forward.setAttribute('aria-label','Avançar doze meses no gráfico');
    controls.append(back,forward);chartHead.append(controls);wrapper.append(chartHead);
    const plotArea=node('div','ed-plot-area');
    const scroller=node('div','ed-scroller');scroller.dataset.ed='chart';scroller.tabIndex=0;scroller.setAttribute('role','region');scroller.setAttribute('aria-label','Gráfico de barras e linha com rolagem horizontal dos últimos 60 meses');
    plotArea.append(scroller);
    const stickyAxis=node('div','ed-yaxis');stickyAxis.dataset.ed='yaxis';stickyAxis.setAttribute('aria-hidden','true');plotArea.append(stickyAxis);
    wrapper.append(plotArea);
    const plotNote=node('p','ed-plot-note','Aguardando dados.');plotNote.dataset.ed='note';wrapper.append(plotNote);section.append(wrapper);
    back.addEventListener('click',()=>scroller.scrollBy({left:-MONTH_WIDTH*12,behavior:'smooth'}));
    forward.addEventListener('click',()=>scroller.scrollBy({left:MONTH_WIDTH*12,behavior:'smooth'}));
    addMetricSection(section,'demand','Demanda elétrica mensal',[
      ['ed-key-bar','Demanda medida (barras)'],['ed-key-line','Demanda medida (linha)'],
      ['ed-key-contract','Demanda contratada'],['ed-key-average','Média da demanda medida']
    ]);
    addMetricSection(section,'consumption','Consumo mensal de energia elétrica — ponta e fora de ponta',[
      ['ed-key-green','Consumo na ponta (kWh)'],['ed-key-red','Consumo fora de ponta (kWh)']
    ]);
    addPieSection(section);
    const err=node('p','ed-error');err.dataset.ed='error';err.hidden=true;section.append(err);
    const before=panel.querySelector('.en-filters') || panel.querySelector('.section');
    if(before)panel.insertBefore(section,before);else panel.append(section);
    const modButton=document.getElementById('mod-energy');
    if(modButton)modButton.addEventListener('click',()=>refresh());
    const refreshButton=document.getElementById('en-refresh');
    if(refreshButton)refreshButton.addEventListener('click',()=>refresh(true));
    if(!panel.hidden)refresh();
    setInterval(()=>{if(!panel.hidden)refresh();},5*60*1000);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
})();
