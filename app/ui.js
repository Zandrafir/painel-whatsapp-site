// Peças de interface usadas no WhatsApp (cartão do cliente) e na página de relatórios.
(function (root) {
  'use strict';
  const L = root.PainelLib;

  function h(tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const f of filhos.flat()) if (f != null && f !== false) el.append(f instanceof Node ? f : String(f));
    return el;
  }

  // ícones de linha (mesmo traço em toda a interface; seguem a cor do texto)
  const TRACOS = {
    robo: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4M9 13v1.5M15 13v1.5M2 13v2M22 13v2"/><circle cx="12" cy="3.5" r="1"/>',
    cadeado: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    olho: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    sino: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.500 7 2.500 7h-17S6 15 6 9M10 20a2.200 2.200 0 0 0 4 0"/>',
    agenda: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.500 3v4M15.500 3v4"/>',
    exportar: '<path d="M12 15V4M8 8l4-4 4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    grafico: '<path d="M4 20h16M7 16v-5M12 16V5M17 16v-8"/>',
    pessoa: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20c1-4 4-5.500 7.500-5.500s6.500 1.500 7.500 5.500"/>',
    chat: '<path d="M4 5h16v11H10l-5 4v-4H4z"/>',
    placa: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 12h10"/>',
    busca: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    olhoFechado: '<path d="M3 3l18 18M10.6 10.7a2 2 0 0 0 2.800 2.800M9.400 5.300A9.500 9.500 0 0 1 12 5c5 0 8.500 4 9.500 7-.4 1.200-1.200 2.600-2.400 3.800M6.200 6.600C4.200 8 3 10 2.500 12c1 3 4.500 7 9.500 7 1.600 0 3-.4 4.300-1"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
    copiar: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>',
    pix: '<path d="M12 3l9 9-9 9-9-9z"/><path d="M8 12h8"/>',
    mais: '<circle cx="5" cy="12" r="1.200"/><circle cx="12" cy="12" r="1.200"/><circle cx="19" cy="12" r="1.200"/>',
    lado: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14.500 4v16"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    lista: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
    etiqueta: '<path d="M4 4h8l8 8-8 8-8-8z"/><circle cx="8.500" cy="8.500" r="1.200"/>',
    relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    repetir: '<path d="M4 11a7 7 0 0 1 12-4l3 3M19 5v5h-5M20 13a7 7 0 0 1-12 4l-3-3M5 19v-5h5"/>',
    fechar: '<path d="M6 6l12 12M18 6L6 18"/>',
    cola: '<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V3h6v2M9 12h6M9 16h4"/>',
    pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/>',
    cel: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    nota: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    gente: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20a6.500 6.500 0 0 1 13 0M16 5a3.500 3.500 0 0 1 0 6.500M18 14a6 6 0 0 1 3.500 6"/>',
    nuvem: '<path d="M7 18a4 4 0 0 1 0-8 6 6 0 0 1 11-1 4.500 4.500 0 0 1 0 9z"/>',
    volta: '<path d="M15 5l-7 7 7 7"/>',
    envia: '<path d="M4 12l16-8-6 16-3-7z"/>',
    ajustes: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  };
  function icone(nome, tam) { const s = h('span', { class: 'svg' }); s.innerHTML = '<svg viewBox="0 0 24 24" width="' + (tam || 18) + '" height="' + (tam || 18) + '" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + TRACOS[nome] + '</svg>'; return s; }

  // desenho da placa Mercosul; nas lojas sem placa vira um nome simples
  function placa(texto, tam) {
    if (!L.seg().placa) return h('span', { class: 'item-nome' }, texto);
    return h('span', { class: 'pl', style: 'font-size:' + (tam || 20) + 'px' }, h('i'), h('b', null, L.soPlaca(texto)));
  }
  function logo(tam) { const s = h('span', { class: 'svg' }); s.innerHTML = '<svg aria-hidden="true" width="' + tam + '" height="' + tam + '" viewBox="0 0 52 52"><rect width="52" height="52" rx="13" fill="#0f9d75"/><path d="M12 13h28a4 4 0 0 1 4 4v15a4 4 0 0 1-4 4H23l-8 7v-7h-3a4 4 0 0 1-4-4V17a4 4 0 0 1 4-4z" fill="#fff"/><path d="M19 30v-5M26 30V20M33 30v-8" stroke="#0f9d75" stroke-width="4" stroke-linecap="round"/></svg>'; return s; }
  const marca = (tam) => h('span', { class: 'marca' }, logo(tam || 28), h('span', { class: 'marca-n' }, 'PlacarCRM'));
  const iniciais = (nome) => { const p = String(nome || '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean); return (p.length ? /^\d/.test(p[0]) ? '#' : p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '') : '?').toUpperCase(); };
  // "Hoje, 10:26", "Ontem, 16:10" ou "28/12, 10:00"
  function quando(iso) {
    const d = new Date(iso); if (!iso || isNaN(d)) return '';
    const dia = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), n = Math.round((dia(new Date()) - dia(d)) / 864e5);
    return (n === 0 ? 'Hoje' : n === 1 ? 'Ontem' : dataCurta(iso) + (d.getFullYear() !== new Date().getFullYear() ? '/' + d.getFullYear() : '')) + ', ' + hora(iso);
  }

  const dataCurta = (iso) => { const d = new Date(iso); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0'); };
  const hora = (iso) => { const d = new Date(iso); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

  // ctx: { editando: {id,campo}|null, editar(id,campo), mudar(lanc, mudancas), abrir(lanc)|null, render() }
  function itemPlaca(l, ctx) {
    const tipo = L.tipoPlaca(l.placa);
    const ed = ctx.editando && ctx.editando.id === l.id ? ctx.editando.campo : null;

    const valor = ed === 'valor'
      ? h('input', { class: 'mini', 'data-campo': 'edit', value: l.valor == null ? '' : String(l.valor).replace('.', ','), placeholder: 'valor',
          onkeydown: (e) => {
            if (e.key === 'Escape') ctx.editar(null);
            if (e.key !== 'Enter') return;
            const v = L.lerValor(e.target.value);
            if (e.target.value.trim() && v == null) { e.target.classList.add('invalido'); return; }
            ctx.mudar(l, { valor: v });
          } })
      : h('button', { class: 'link valor' + (l.valor == null ? ' vazio' : ''), title: 'Editar valor', onclick: () => ctx.editar(l.id, 'valor') },
          l.valor == null ? '+ valor' : L.formatarValor(l.valor));

    let pagamento;
    if (ed === 'nf') {
      const campo = h('input', { class: 'mini', 'data-campo': 'edit', placeholder: 'nº NF (opcional)', value: l.nf || '',
        onkeydown: (e) => { if (e.key === 'Enter') ctx.mudar(l, { pago: true, nf: e.target.value.trim() }); if (e.key === 'Escape') ctx.editar(null); } });
      pagamento = h('span', { class: 'nf' }, campo, h('button', { class: 'btn verde', onclick: () => ctx.mudar(l, { pago: true, nf: campo.value.trim() }) }, 'Confirmar'));
    } else if (l.pago) {
      pagamento = h('span', { class: 'pago' }, 'Pago' + (l.nf ? ' · NF ' + l.nf : ''),
        h('button', { class: 'link', title: 'Desfazer pagamento', onclick: () => ctx.mudar(l, { pago: false, nf: '' }) }, 'desfazer'));
    } else {
      pagamento = h('button', { class: 'btn', onclick: () => ctx.editar(l.id, 'nf') }, 'Pago');
    }

    const status = h('span', { class: 'status' }, Object.entries(L.STATUS).map(([k, txt]) =>
      h('button', { class: 'chip' + (l.status === k ? ' ativo ' + k : ''), onclick: () => l.status !== k && ctx.mudar(l, { status: k }) }, txt)));

    const cliente = ctx.abrir ? h('button', { class: 'link cliente', title: 'Abrir conversa', onclick: () => ctx.abrir(l) }, l.nomeConversa || l.telefone || '—')
      : ctx.mostrarNome ? h('span', { class: 'cliente' }, l.nomeConversa || l.telefone || '—') : null;

    const excluir = ed === 'excluir'
      ? h('span', { class: 'confirmar' }, 'Excluir?',
          h('button', { class: 'link perigo', onclick: () => ctx.mudar(l, { excluido: true }) }, 'sim'),
          h('button', { class: 'link', onclick: () => ctx.editar(null) }, 'não'))
      : h('button', { class: 'link apagado', title: 'Excluir', onclick: () => ctx.editar(l.id, 'excluir') }, 'excluir');

    return h('div', { class: 'item' + (l.pago ? ' foiPago' : '') },
      h('div', { class: 'topo' },
        h('span', { class: L.seg().placa ? 'placa' + (tipo ? '' : ' suspeita') : 'item-nome', title: !L.seg().placa ? null : tipo ? 'Placa ' + tipo : 'Formato fora do padrão' }, L.formatarPlaca(l.placa)),
        cliente, h('span', { class: 'quando' }, dataCurta(l.criadoEm) + ' ' + hora(l.criadoEm)), excluir),
      h('div', { class: 'meio' }, status),
      h('div', { class: 'base' }, valor, pagamento));
  }

  function listaPlacas(itens, ctx, vazio) {
    return itens.length ? h('div', { class: 'lista' }, itens.map((l) => itemPlaca(l, ctx))) : h('p', { class: 'vazio' }, vazio);
  }

  const VEICULOS = { automovel: 'Automóvel', caminhao: 'Caminhão', onibus: 'Ônibus', microonibus: 'Micro-ônibus', utilitario: 'Utilitário', motocicleta: 'Motocicleta' };
  const veiculo = (v) => { const t = String(v || '').trim().toLowerCase(); return VEICULOS[t] || L.maiuscula(t); };

  // resposta da conferência da lista do despachante
  function resultadoLista(r) {
    const falta = r.filter((x) => x.estado === 'nao'), n = (e) => r.filter((x) => x.estado === e).length;
    if (!r.length) return [h('p', { class: 'cinza' }, 'Não achei nenhuma placa nesse texto.')];
    return [h('p', { class: 'cinza' }, n('ok') + ' conferem, ' + n('valor') + ' com valor diferente, ' + falta.length + ' sem registro aqui'),
      ...r.map((x) => h('div', { class: 'ld-linha' }, placa(x.placa, 16), h('span', null, x.valor != null ? L.formatarValor(x.valor) : ''), h('span', { class: 'sit ' + (x.estado === 'ok' ? 'ok' : x.estado === 'valor' ? 'producao' : 'falta') }, x.estado === 'ok' ? 'Confere' : x.estado === 'valor' ? 'Aqui está ' + L.formatarValor(x.lanc.valor) : 'Não está aqui'))),
      falta.length ? h('button', { class: 'b2', onclick: (e) => { const b = e.currentTarget; navigator.clipboard.writeText(falta.map((x) => x.placa).join('\n')).then(() => { b.textContent = 'Copiado'; }); } }, 'Copiar as que faltam') : ''];
  }

  function resumo(r) {
    return h('div', { class: 'resumo' },
      h('div', null, h('b', null, String(r.qtd)), h('small', null, r.qtd === 1 ? L.seg().item : L.seg().itens)),
      h('div', null, h('b', null, L.formatarValor(r.total)), h('small', null, 'total')),
      h('div', null, h('b', { class: 'verde' }, L.formatarValor(r.recebido)), h('small', null, 'recebido')),
      h('div', null, h('b', { class: 'laranja' }, L.formatarValor(r.aReceber)), h('small', null, 'a receber')));
  }

  root.PainelUI = { h, icone, veiculo, resultadoLista, placa, logo, marca, iniciais, quando, dataCurta, hora, itemPlaca, listaPlacas, resumo };
})(globalThis);
