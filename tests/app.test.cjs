'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../app.js'), 'utf8');
const key = 'codice-treino-360x-v1';

function backupV16() {
  return {
    app: 'codice-do-treino-360x',
    versao: 16,
    exportado: '2026-11-08T15:00:00.000Z',
    treinos: [{
      id: 'treino-1', nome: 'Força', data: '2026-11-06', status: 'concluido',
      criado: 1793977200000, concluido: 1793980800000, texto: 'Supino 2x10 20kg',
      blocos: [{
        id: 'bloco-1',
        itens: [{
          nome: 'Supino', series: 2, alvo: 10, un: 'reps', carga: 20,
          feito: [true, true], extra: [true], real: 11, alvoBase: 10
        }]
      }]
    }],
    corpo: [{id: 'medida-1', data: '2026-11-05', peso: 80.5, cintura: 90, altura: 180}],
    modelos: [{n: 'Meu treino', t: 'Supino 2x10'}],
    metas: [{id: 'meta-1', tipo: 'peso', criado: '2026-11-05', prazo: '2027-01-05', inicio: 80.5, alvo: 79}],
    ativo: 'treino-1',
    cfg: {view: 'mob', desc: 120, autoDesc: false, hmMeses: 12}
  };
}

function abrir(storage = new Map()) {
  const elements = new Map();
  const classList = {add() {}, remove() {}, toggle() {}};
  function elemento(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, {classList, style: {}, dataset: {}, querySelectorAll: () => []});
    }
    return elements.get(selector);
  }
  const context = vm.createContext({
    document: {
      body: elemento('body'),
      querySelector: elemento,
      querySelectorAll: () => [],
      getElementById: id => elemento('#' + id),
      addEventListener() {}
    },
    window: {addEventListener() {}, scrollTo() {}},
    navigator: {},
    localStorage: {
      getItem: name => storage.get(name) ?? null,
      setItem: (name, value) => storage.set(name, value)
    },
    clearInterval() {},
    clearTimeout() {},
    setTimeout() {}
  });
  vm.runInContext(source, context, {filename: 'app.js'});
  return {
    elemento,
    run: code => vm.runInContext(code, context),
    async selecionarBackup(data) {
      const input = elemento('#fImport');
      input.files = [{text: async () => JSON.stringify(data)}];
      await input.onchange({target: input});
    }
  };
}

test('backup v16 passa pela prévia e restaura treinos, medidas, modelos, metas e preferências', async () => {
  const storage = new Map();
  const app = abrir(storage);
  const backup = backupV16();
  await app.selecionarBackup(backup);
  assert.equal(storage.has(key), false);
  assert.equal(app.elemento('#importPreview').hidden, false);
  app.elemento('#btnImport').onclick();

  const {app: id, versao, exportado, ...esperado} = backup;
  esperado.cfg = {...esperado.cfg, tema: 'escuro'}; // backups anteriores recebem o tema padrão
  const salvo = JSON.parse(storage.get(key));
  assert.deepEqual(salvo, esperado);
  const {app: novoId, versao: novaVersao, exportado: novaData, ...reexportado} = JSON.parse(app.run('backupTxt()'));
  assert.equal(novoId, id);
  assert.ok(novaVersao >= versao);
  assert.ok(Number.isFinite(Date.parse(novaData)));
  assert.deepEqual(reexportado, esperado);
});

test('backup recusa cargas, unidades, identificadores e datas com HTML interpolável', async () => {
  const original = JSON.stringify(backupV16());
  const storage = new Map([[key, original]]);
  const app = abrir(storage);
  const payload = '\"><img src=x onerror=alert(1)>';
  const alterar = [
    b => { b.treinos[0].blocos[0].itens[0].carga = payload; },
    b => { b.treinos[0].blocos[0].itens[0].un = payload; },
    b => { b.treinos[0].id = payload; },
    b => { b.corpo[0].data = payload; },
    b => { b.metas[0].prazo = payload; }
  ];
  for (const injetar of alterar) {
    const backup = backupV16();
    injetar(backup);
    await app.selecionarBackup(backup);
    assert.equal(app.elemento('#importPreview').hidden, true);
    assert.match(app.elemento('#toast').textContent, /Backup inválido/);
    app.elemento('#btnImport').onclick();
    assert.equal(storage.get(key), original);
  }
});

test('nome livre passa como texto e aparece escapado no checklist', async () => {
  const app = abrir();
  const backup = backupV16();
  backup.treinos[0].blocos[0].itens[0].nome = '<img src=x onerror=alert(1)>';
  await app.selecionarBackup(backup);
  app.elemento('#btnImport').onclick();
  app.run('renderCheck()');
  const checklist = app.elemento('#cBody').innerHTML;
  assert.match(checklist, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(checklist, /<img src=x/);
});

test('uma janela antiga não sobrescreve gravação mais recente', () => {
  const storage = new Map();
  const nova = abrir(storage);
  const antiga = abrir(storage);
  assert.equal(nova.run('DB.cfg.desc = 180; save()'), true);
  assert.equal(antiga.run('DB.cfg.desc = 45; save()'), false);
  assert.equal(JSON.parse(storage.get(key)).cfg.desc, 180);
  assert.match(antiga.elemento('#storageNotice').textContent, /Outra janela/);
});

test('a semana começa na segunda nas datas civis em diferentes fusos', () => {
  const previous = process.env.TZ;
  try {
    for (const timezone of ['America/Fortaleza', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
      process.env.TZ = timezone;
      const app = abrir();
      assert.equal(app.run('semanaISO("2026-11-02")'), '2026-11-02', timezone);
      assert.equal(app.run('semanaISO("2026-11-08")'), '2026-11-02', timezone);
      assert.equal(app.run('semanaISO("2027-01-01")'), '2026-12-28', timezone);
      assert.equal(app.run('diasEntre("2026-03-07", "2026-03-09")'), 2, timezone);
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('tema claro e preferências da esteira sobrevivem ao backup; valores inválidos voltam ao padrão', async () => {
  const storage = new Map();
  const app = abrir(storage);
  const backup = backupV16();
  backup.versao = 18;
  backup.cfg = {...backup.cfg, tema: 'claro', esteira: {tipo: 'subida', dur: 45, nivel: 3, vc: 5.8, vr: 9, incMax: 15, idade: 37}};
  await app.selecionarBackup(backup);
  app.elemento('#btnImport').onclick();
  const salvo = JSON.parse(storage.get(key));
  assert.equal(salvo.cfg.tema, 'claro');
  assert.deepEqual(salvo.cfg.esteira, {tipo: 'subida', dur: 45, nivel: 3, vc: 5.8, vr: 9, incMax: 15, idade: 37});

  const ruim = backupV16();
  ruim.cfg = {...ruim.cfg, tema: '<script>', esteira: {tipo: 'voar', dur: 999, nivel: 9, vc: -1, vr: 'x', incMax: 99, idade: 3}};
  const outra = abrir();
  await outra.selecionarBackup(ruim);
  outra.elemento('#btnImport').onclick();
  assert.equal(outra.run('DB.cfg.tema'), 'escuro');
  assert.deepEqual(JSON.parse(outra.run('JSON.stringify(DB.cfg.esteira)')), {tipo: 'z2', dur: 30, nivel: 2, vc: 5.5, vr: 8, incMax: 12, idade: 37});
});

test('plano de esteira respeita duração, teto de inclinação e gera checklist com timers', () => {
  const app = abrir();
  for (const tipo of ['leve', 'z2', 'subida', 'inter', 'corrida']) {
    for (const dur of [20, 30, 45, 60]) {
      for (const nivel of [1, 2, 3]) {
        const plano = JSON.parse(app.run(`JSON.stringify(planoEsteira({tipo:'${tipo}',dur:${dur},nivel:${nivel},vc:5.5,vr:8,incMax:10,idade:37}))`));
        const total = plano.reduce((a, s) => a + s.min, 0);
        assert.equal(total, dur, `${tipo} ${dur} ${nivel}`);
        assert.ok(plano.every(s => s.inc >= 0 && s.inc <= 10 && s.kmh >= 1.5 && s.min > 0), `${tipo} ${dur} ${nivel}`);
        const texto = plano.map(s => app.run(`linhaEsteira(${JSON.stringify(s)})`)).join('\n');
        const blocos = JSON.parse(app.run(`JSON.stringify(parseTreino(${JSON.stringify(texto)}))`));
        assert.equal(blocos.length, plano.length);
        blocos.forEach((b, i) => {
          assert.equal(b.itens[0].un, 'min');
          assert.equal(b.itens[0].alvo, plano[i].min);
          assert.equal(b.itens[0].carga, null);
        });
      }
    }
  }
  // 30 min de caminhada a 6 km/h e 5% para 80 kg ≈ ACSM: VO2 = 0,1·100 + 1,8·100·0,05 + 3,5 = 22,5 mL/kg/min → 22,5·80/1000·5·30 = 270 kcal
  const t = JSON.parse(app.run(`JSON.stringify(totaisEsteira([{min:30,kmh:6,inc:5,modo:'caminhada'}],80))`));
  assert.equal(t.kcal, 270);
  assert.equal(t.km, 3);
  assert.equal(t.elev, 150);
});

test('esteira de hoje segue o rodízio, a fase e a regra de HIIT só a partir da semana 5', () => {
  const app = abrir();
  const dia = d => JSON.parse(app.run(`JSON.stringify(esteiraDoDia('${d}'))`));
  // semana 1: segunda = Retomada A (força) → Zona 2 20' nível 1; terça = Mobilidade → leve; quarta = plantão → leve
  assert.deepEqual([dia('2026-11-02').tipo, dia('2026-11-02').dur, dia('2026-11-02').nivel], ['z2', 20, 1]);
  assert.equal(dia('2026-11-03').tipo, 'leve');
  assert.equal(dia('2026-11-04').tipo, 'leve');
  // semana 2: terça = Zona 2 + Core → Zona 2 30'
  assert.deepEqual([dia('2026-11-10').tipo, dia('2026-11-10').dur], ['z2', 30]);
  // semana 5: terça = HIIT Bike → intervalado; semana 8 (deload) volta ao nível 1
  assert.equal(dia('2026-12-01').tipo, 'inter');
  assert.equal(dia('2026-12-22').nivel, 1);
});

test('sessão de esteira soma só os segmentos marcados e usa o Feito quando informado', () => {
  const app = abrir();
  const texto = ['Aquecimento — 4,7 km/h · 1% 5min', 'Zona 2 — 6 km/h · 5% 30min', 'Desaquecimento — 4,5 km/h · 0% 5min'].join('\n');
  app.run(`DB.corpo=[{id:'m1',data:'2026-11-01',peso:80}];
    var w={id:'e1',nome:'Esteira',data:'2026-11-10',texto:${JSON.stringify(texto)},blocos:parseTreino(${JSON.stringify(texto)}),status:'concluido',criado:1,tipo:'esteira'};
    w.blocos[1].itens[0].feito=[true];`);
  const s1 = JSON.parse(app.run('JSON.stringify(esteiraSessao(w))'));
  assert.equal(s1.min, 30);
  assert.equal(s1.km, 3);
  assert.equal(s1.kcal, 270); // mesma conta do ACSM: 22,5 mL/kg/min × 80 kg × 30 min
  assert.equal(s1.vel, 6);
  app.run('w.blocos[1].itens[0].real=40');
  assert.equal(JSON.parse(app.run('JSON.stringify(esteiraSessao(w))')).km, 4);
  app.run('w.blocos.forEach(b=>b.itens[0].feito=[false])');
  assert.equal(app.run('esteiraSessao(w)'), null);
});

test('mesclar junta dois aparelhos sem apagar nada e fica com a versão mais completa de cada treino', async () => {
  const storage = new Map();
  const app = abrir(storage);
  const iphone = backupV16();                       // treino-1 concluído, medida-1, meta-1
  await app.selecionarBackup(iphone);
  app.elemento('#btnImport').onclick();

  const mac = backupV16();
  mac.versao = 20;
  mac.cfg = {view: 'desk', desc: 60, autoDesc: true, hmMeses: 6, tema: 'claro'};
  mac.treinos[0] = {...mac.treinos[0], status: 'ativo', concluido: undefined,
    blocos: [{id: 'bloco-1', itens: [{...mac.treinos[0].blocos[0].itens[0], feito: [true, false], extra: []}]}]};
  mac.treinos.push({id: 'treino-2', nome: 'Esteira', data: '2026-11-12', status: 'concluido', criado: 1794000000000,
    texto: 'Zona 2 — 6 km/h · 5% 30min', tipo: 'esteira',
    blocos: [{id: 'b2', itens: [{nome: 'Zona 2 — 6 km/h · 5%', series: 1, alvo: 30, un: 'min', carga: null, feito: [true], extra: []}]}]});
  mac.corpo.push({id: 'medida-2', data: '2026-11-12', peso: 79.8});
  mac.corpo.push({id: 'outro-id', data: '2026-11-05', peso: 80.5, cintura: 90, altura: 180}); // mesma medida, id diferente
  mac.modelos.push({n: 'Esteira Zona 2', t: 'Zona 2 — 6 km/h · 5% 30min'});

  await app.selecionarBackup(mac);
  assert.match(app.elemento('#importSummary').innerHTML, /<b>1<\/b> treino\(s\) novo\(s\), atualiza <b>0<\/b>/);
  app.elemento('#btnMesclar').onclick();

  const salvo = JSON.parse(storage.get(key));
  assert.deepEqual(salvo.treinos.map(w => w.id), ['treino-1', 'treino-2']);
  assert.equal(salvo.treinos[0].status, 'concluido');           // a versão concluída do iPhone vence a ativa do Mac
  assert.deepEqual(salvo.treinos[0].blocos[0].itens[0].feito, [true, true]);
  assert.equal(salvo.treinos[1].tipo, 'esteira');
  assert.deepEqual(salvo.corpo.map(c => c.id), ['medida-1', 'medida-2']); // duplicata por conteúdo não entra
  assert.equal(salvo.modelos.length, 2);
  assert.equal(salvo.metas.length, 1);
  assert.equal(salvo.cfg.view, 'mob');                            // preferências deste aparelho ficam
  assert.ok(Number.isFinite(Date.parse(salvo.cfg.ultimaSync)));

  // mesclar de novo o mesmo arquivo não duplica nada
  await app.selecionarBackup(mac);
  app.elemento('#btnMesclar').onclick();
  assert.equal(JSON.parse(storage.get(key)).treinos.length, 2);
  assert.equal(JSON.parse(storage.get(key)).corpo.length, 2);
});

test('backup colado em texto passa pela mesma validação', () => {
  const app = abrir();
  app.elemento('#tImport').value = JSON.stringify(backupV16());
  app.elemento('#btnLerColado').onclick();
  assert.equal(app.elemento('#importPreview').hidden, false);
  app.elemento('#tImport').value = '{"app":"outro"}';
  app.elemento('#btnLerColado').onclick();
  assert.equal(app.elemento('#importPreview').hidden, true);
  assert.match(app.elemento('#toast').textContent, /Backup inválido/);
});

test('tema automático é aceito no backup e, sem preferência do aparelho, cai no escuro', async () => {
  const storage = new Map();
  const app = abrir(storage);
  const backup = backupV16();
  backup.versao = 20;
  backup.cfg = {...backup.cfg, tema: 'auto'};
  await app.selecionarBackup(backup);
  app.elemento('#btnImport').onclick();
  assert.equal(JSON.parse(storage.get(key)).cfg.tema, 'auto');
  assert.equal(app.run('temaEfetivo()'), 'escuro');
});

test('reabrir após gerar esteira mantém o treino ativo, o histórico e as preferências', async () => {
  const storage = new Map();
  const inicial = abrir(storage);
  await inicial.selecionarBackup(backupV16());
  inicial.elemento('#btnImport').onclick();
  inicial.elemento('#eTipo').value = 'subida';
  inicial.elemento('#eGerar').onclick();
  inicial.run('getW(DB.ativo).blocos[0].itens[0].feito[0] = true; save()');
  const antes = storage.get(key);
  const salvo = JSON.parse(antes);
  assert.equal(salvo.treinos.length, 2);
  assert.equal(salvo.cfg.esteira.tipo, 'subida');

  const reaberto = abrir(storage);
  assert.equal(storage.get(key), antes);
  assert.equal(reaberto.run('leituraFalhou'), false);
  assert.deepEqual(JSON.parse(reaberto.run('JSON.stringify(DB)')), salvo);
  assert.equal(reaberto.elemento('#eTipo').value, 'subida');
  assert.deepEqual(JSON.parse(reaberto.run('backupTxt()')).treinos, salvo.treinos);
  assert.equal(reaberto.run('save()'), true);
  assert.deepEqual(JSON.parse(storage.get(key)), salvo);
});

test('mesclar avisa sobre conflitos e preserva cargas, séries e extras mesmo se o backup foi concluído', async () => {
  for (const divergencia of [{carga: 35}, {feito: [false, true]}, {extra: []}]) {
    const local = backupV16();
    local.treinos[0].status = 'ativo';
    delete local.treinos[0].concluido;
    const storage = new Map([[key, JSON.stringify(local)]]);
    const app = abrir(storage);
    const recebido = backupV16();
    Object.assign(recebido.treinos[0].blocos[0].itens[0], divergencia);
    recebido.treinos.push({...backupV16().treinos[0], id: 'treino-2', nome: 'Novo treino'});

    for (let vez = 0; vez < 2; vez++) {
      await app.selecionarBackup(recebido);
      assert.match(app.elemento('#importSummary').innerHTML, /conflito/i);
      app.elemento('#btnMesclar').onclick();
      assert.deepEqual(JSON.parse(storage.get(key)).treinos, [local.treinos[0], recebido.treinos[1]]);
    }
  }
});

test('mesclar aceita progresso compatível no mesmo treino ativo', async () => {
  const recebido = backupV16();
  recebido.treinos[0].status = 'ativo';
  delete recebido.treinos[0].concluido;
  const local = structuredClone(recebido);
  Object.assign(local.treinos[0].blocos[0].itens[0], {feito: [true, false], extra: []});
  const storage = new Map([[key, JSON.stringify(local)]]);
  const app = abrir(storage);

  await app.selecionarBackup(recebido);
  app.elemento('#btnMesclar').onclick();
  assert.deepEqual(JSON.parse(storage.get(key)).treinos, recebido.treinos);
});

test('falha de leitura não exporta um histórico vazio nem modifica o original', async () => {
  const original = '{"treinos":';
  const storage = new Map([[key, original]]);
  const app = abrir(storage);
  assert.equal(app.run('leituraFalhou'), true);
  assert.equal(app.run('backupTxt()'), null);
  await app.elemento('#btnExport').onclick();
  await app.elemento('#btnCopy').onclick();
  assert.match(app.elemento('#toast').textContent, /backup vazio/);
  await app.selecionarBackup(backupV16());
  app.elemento('#btnMesclar').onclick();
  assert.equal(storage.get(key), original);
  assert.equal(app.run('save()'), false);
});

test('atualizar respeita o cronômetro e a sessão de outra janela', () => {
  const app = abrir();
  app.run(`
    var pedidos=0, recargas=0, location={reload(){ recargas++ }};
    swReg={waiting:{postMessage(msg){if(msg.tipo==="atualizar-codice")pedidos++}}};
    TM.h=1;
  `);
  app.elemento('#btnUpd').onclick();
  assert.equal(app.run('pedidos'), 0);
  assert.match(app.elemento('#toast').textContent, /cronômetro/);
  app.run('swReg.waiting=null; aoTrocarControle()');
  assert.equal(app.run('recargas'), 0);
  app.run('TM.h=null');
  app.elemento('#btnBuscarVer').onclick();
  assert.equal(app.run('recargas'), 1);
});

test('a atualização solicitada recarrega uma vez e evita descartar alterações não salvas', () => {
  const storage = new Map();
  const app = abrir(storage);
  app.run(`
    var pedidos=0, recargas=0, location={reload(){recargas++}};
    swReg={waiting:{postMessage(){pedidos++}}};
  `);
  storage.set(key, JSON.stringify(backupV16()));
  assert.equal(app.run('DB.cfg.desc=45; save()'), false);
  app.elemento('#btnUpd').onclick();
  assert.equal(app.run('pedidos'), 0);
  assert.equal(app.run('recargas'), 0);
  assert.match(app.elemento('#toast').textContent, /sem salvar/);

  const outra = abrir(storage);
  outra.run(`
    var pedidos=0, recargas=0, location={reload(){recargas++}};
    swReg={waiting:{postMessage(){pedidos++}}};
  `);
  outra.elemento('#btnUpd').onclick();
  assert.equal(outra.run('pedidos'), 1);
  outra.run('aoTrocarControle(); aoTrocarControle()');
  assert.equal(outra.run('recargas'), 1);
});

test('falha de rede não confirma que a versão está em dia', async () => {
  const app = abrir();
  app.run('swReg={async update(){throw new Error("offline")}}');
  await app.elemento('#btnBuscarVer').onclick();
  assert.match(app.elemento('#statusVer').textContent, /internet/);
});
