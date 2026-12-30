// Lüyi no celular: só consulta. Lê um arquivo da pasta do aplicativo no Dropbox do escritório.
// Os dados ficam só na memória: nada de cliente é guardado no aparelho. Todo texto entra como texto, nunca como HTML.
import { CHAVE_DO_APP } from "./chave.js";

const AQUI = new URL("./", location.href).href;
const $ = s => document.querySelector(s);
const DIA = 864e5;
let D = null, aba = "agenda", busca = "", quem = "", demonstracao = false, ocupado = false;

// ------------------------------------------------------------------ apoio
function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith("on") ? e.addEventListener(k.slice(2), v) : k in e ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...filhos.flat(Infinity).filter(f => f !== null && f !== undefined && f !== "" && f !== false));
  return e;
}
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daqui = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const dia = s => new Date(s + "T12:00");
const br = s => s ? dia(s).toLocaleDateString("pt-BR") : "";
const longo = s => {
  const nome = s === daqui(0) ? "Hoje" : s === daqui(1) ? "Amanhã" : dia(s).toLocaleDateString("pt-BR", { weekday: "long" }).replace("-feira", "");
  return `${nome[0].toUpperCase()}${nome.slice(1)}, ${br(s)}`;
};
const momento = t => new Date(t * 1000).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const simples = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const guarda = {
  ler(k) { try { return JSON.parse(localStorage.getItem("luyi-" + k)); } catch { return null; } },
  por(k, v) { v === null ? localStorage.removeItem("luyi-" + k) : localStorage.setItem("luyi-" + k, JSON.stringify(v)); },
};

// ------------------------------------------------------------------ Dropbox (código com PKCE, sem segredo na página)
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
let acesso = null; // { token, ate }

async function entrar(manter) {
  const segredo = b64(crypto.getRandomValues(new Uint8Array(48))), estado = b64(crypto.getRandomValues(new Uint8Array(16)));
  guarda.por("ida", { segredo, estado, manter, ate: Date.now() + 15 * 60e3 });
  const p = new URLSearchParams({
    client_id: CHAVE_DO_APP, response_type: "code", redirect_uri: AQUI, state: estado, scope: "files.content.read",
    code_challenge_method: "S256", code_challenge: b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(segredo))),
    token_access_type: manter ? "offline" : "online",
  });
  location.assign("https://www.dropbox.com/oauth2/authorize?" + p);
}

async function pedirToken(campos) {
  const r = await fetch("https://api.dropboxapi.com/oauth2/token", { method: "POST", body: new URLSearchParams({ client_id: CHAVE_DO_APP, ...campos }) });
  if (r.status === 400 || r.status === 401) { guarda.por("manter", null); throw new Error("entrar"); }
  if (!r.ok) throw new Error("O Dropbox não respondeu agora. Tente de novo em instantes.");
  const t = await r.json();
  acesso = { token: t.access_token, ate: Date.now() + (t.expires_in - 120) * 1000 };
  return t;
}

async function voltaDoDropbox() {
  const q = new URLSearchParams(location.search);
  if (!q.has("code") && !q.has("error")) return "";
  history.replaceState(null, "", AQUI);
  const ida = guarda.ler("ida");
  guarda.por("ida", null);
  if (q.has("error")) return "A autorização foi cancelada no Dropbox.";
  if (!ida || ida.estado !== q.get("state") || ida.ate < Date.now()) return "A entrada expirou. Toque em Entrar de novo.";
  const t = await pedirToken({ grant_type: "authorization_code", code: q.get("code"), code_verifier: ida.segredo, redirect_uri: AQUI });
  if (ida.manter && t.refresh_token) guarda.por("manter", t.refresh_token);
  return "";
}

async function token() {
  if (acesso && acesso.ate > Date.now()) return acesso.token;
  const manter = guarda.ler("manter");
  if (!manter) throw new Error("entrar");
  await pedirToken({ grant_type: "refresh_token", refresh_token: manter });
  return acesso.token;
}

async function baixar() {
  if (demonstracao) { // as datas do exemplo acompanham o dia, para ele não envelhecer
    const d = await (await fetch("exemplo.json")).json(), passo = Math.floor((dia(daqui(0)) - dia(iso(new Date(d.gerado * 1000)))) / DIA + .5);
    const anda = v => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) ? iso(new Date(dia(v).getTime() + passo * DIA))
      : Array.isArray(v) ? v.map(anda) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, anda(x)])) : v;
    return { ...anda(d), gerado: Date.now() / 1000 };
  }
  const t = await token();
  for (let vez = 0; ; vez++) {
    let r;
    try {
      r = await fetch("https://content.dropboxapi.com/2/files/download", {
        method: "POST", cache: "no-store", headers: { Authorization: "Bearer " + t, "Dropbox-API-Arg": '{"path":"/consulta.json"}' },
      });
    } catch (e) {
      if (vez < 2) { await new Promise(f => setTimeout(f, 700)); continue; } // há relatos de recusa passageira do Dropbox
      throw new Error(navigator.onLine ? "Não consegui falar com o Dropbox. Tente de novo." : "Sem internet. A Lüyi precisa dela para buscar os dados.");
    }
    if (r.status === 401) { acesso = null; throw new Error("entrar"); }
    if (r.status === 409) throw Object.assign(new Error("Conta ligada. Os dados chegam quando um computador do escritório refizer o painel."), { calmo: true });
    if (!r.ok) throw new Error(`O Dropbox recusou o pedido (${r.status}). Tente de novo em instantes.`);
    return r.json();
  }
}

async function sair() {
  if (acesso) fetch("https://api.dropboxapi.com/2/auth/token/revoke", { method: "POST", headers: { Authorization: "Bearer " + acesso.token } }).catch(() => 0);
  acesso = null; D = null; demonstracao = false;
  guarda.por("manter", null);
  telaEntrada();
}

// ------------------------------------------------------------------ telas
function telaEntrada(aviso = "", calmo = false) {
  $("#topo").replaceChildren(el("div", {}, el("h1", { textContent: "Lüyi" })));
  $("#abas").replaceChildren();
  const manter = el("input", { type: "checkbox" });
  $("#tela").replaceChildren(el("section", { className: "entrada" },
    el("img", { src: "icone-192.png", alt: "" }), el("h2", { textContent: "Lüyi" }),
    aviso && el("p", { className: calmo ? "faixa calma" : "faixa", textContent: aviso }),
    CHAVE_DO_APP
      ? [el("p", { className: "fraco", textContent: "Consulta de prazos, audiências e publicações. Entre com o Dropbox do escritório." }),
         el("label", {}, manter, el("span", {}, "Manter conectado neste aparelho", el("span", { className: "fraco", style: "display:block", textContent: "Só em aparelho seu, com bloqueio de tela." }))),
         el("button", { className: "principal", textContent: "Entrar com o Dropbox", onclick: () => entrar(manter.checked) })]
      : el("p", { className: "fraco", textContent: "A ligação com o Dropbox do escritório ainda não foi configurada." }),
    el("button", { className: "leve", textContent: "Ver com dados fictícios", onclick: () => { demonstracao = true; carregar(); } })));
}

async function carregar() {
  if (ocupado) return;
  ocupado = true;
  if (!D) $("#tela").replaceChildren(el("p", { className: "fraco", textContent: "Buscando os dados…" }));
  try {
    const novo = await baixar();
    if (novo.formato !== 1) throw new Error("O aplicativo precisa ser atualizado. Feche e abra de novo.");
    D = novo;
    D.lido = Date.now() / 1000;
    if (!D.autores.includes(quem)) quem = "";
    desenhar();
  } catch (e) {
    if (e.message === "entrar") { D = null; telaEntrada(); }
    else if (D) desenhar(e.message);
    else {
      telaEntrada(e.message, e.calmo);
      if (!demonstracao && (acesso || guarda.ler("manter"))) $(".entrada label").replaceWith(), $(".entrada .principal").replaceWith(el("button", { className: "principal", textContent: "Tentar de novo", onclick: carregar }));
    }
  } finally { ocupado = false; }
}

const meu = x => !quem || !x.quem?.length || x.quem.includes(quem);
const casa = (...t) => { const alvo = simples(t.flat().join(" ")); return simples(busca).split(/\s+/).every(p => alvo.includes(p)); };
const linha = (rotulo, valor) => valor && valor.length ? el("p", {}, el("b", { textContent: rotulo + ": " }), String(valor)) : null;
const donos = x => x.quem?.length ? x.quem.join(" e ") : "Sem responsável definido";
const lista = (itens, vazio = "Nada nesta lista.") => itens.length ? itens : [el("p", { className: "fraco", textContent: vazio })];

function cartao(titulo, sub, dentro, passou) {
  return el("details", { className: passou ? "passou" : "" }, el("summary", {}, el("b", { textContent: titulo }), sub.filter(Boolean).map(s => el("span", { textContent: s }))),
    el("div", { className: "dentro" }, dentro));
}
const situacao = p => !p.data ? (p.sigilosa ? "Sigilosa, sem texto no Diário" : "Sem prazo expresso no texto") : p.confirmado ? "Data confirmada pelo advogado" : "Data ESTIMADA, a confirmar";

function cartaoPublicacao(p, passou = false) {
  return cartao([p.tipo, p.cliente].filter(Boolean).join(" · "),
    [p.data && `Data-limite: ${br(p.data)}`, situacao(p), `Disponibilizada em ${br(p.publicada)} · ${p.tribunal}`],
    [linha("Prazo escrito", p.prazos.join(", ")), linha("Processo", p.numero), linha("Órgão", p.orgao), linha("Classe", p.classe),
     linha("Parte contrária", p.contraria), linha("Responsável", donos(p)), linha("Texto", p.resumo), (p.avisos || []).map(a => el("p", { className: "fraco", textContent: a }))], passou);
}
function cartaoItem(i, passou = false) {
  return cartao((i.hora ? i.hora + " · " : "") + i.titulo, [`${i.tipo[0].toUpperCase()}${i.tipo.slice(1)}${i.cliente ? " · " + i.cliente : ""}`, donos(i)],
    [linha("Data", i.data && br(i.data) + (i.ate && i.ate !== i.data ? ` a ${br(i.ate)}` : "")), linha("Processo", i.numero), linha("Tribunal", i.tribunal), linha("Observação", i.observacao),
     i.especie === "m" && el("p", { textContent: "Lida do texto da publicação e não localizada na agenda: conferir." }),
     el("p", { className: "fraco", textContent: "Baixa e alteração são feitas no computador." })], passou);
}

const TELAS = {
  agenda() {
    const hoje = daqui(0), fim = x => x.ate || x.data;
    const todos = [...D.itens.map(x => ({ x, c: cartaoItem })), ...D.publicacoes.filter(p => p.data).map(x => ({ x, c: cartaoPublicacao }))]
      .filter(({ x }) => meu(x) && casa(x.titulo || x.tipo, x.cliente, x.numero, x.contraria));
    const com = todos.filter(({ x }) => x.data).sort((a, b) => (a.x.data + (a.x.hora || "99")).localeCompare(b.x.data + (b.x.hora || "99")));
    const porDia = (xs, passou) => {
      let d = "";
      return lista(xs.flatMap(({ x, c }) => { const t = x.data !== d ? [el("h3", { textContent: longo(x.data) })] : []; d = x.data; return [...t, c(x, passou)]; }));
    };
    const passou = com.filter(({ x }) => fim(x) < hoje && fim(x) >= daqui(-15)).reverse(), antigos = com.filter(({ x }) => fim(x) < daqui(-15)).length;
    const vem = com.filter(({ x }) => fim(x) >= hoje), semana = daqui(7), sem = todos.filter(({ x }) => !x.data);
    const depois = vem.filter(({ x }) => x.data > semana);
    return [el("h2", { textContent: "Próximos 7 dias" }), ...porDia(vem.filter(({ x }) => x.data <= semana)),
      el("h2", { textContent: `Data passada, sem baixa (${passou.length})` }), el("p", { className: "fraco", textContent: `Últimos 15 dias.${antigos ? ` Há mais ${antigos} de antes disso, no computador.` : ""}` }), ...porDia(passou, true),
      el("h2", { textContent: `Depois (${depois.length})` }), ...porDia(depois),
      el("h2", { textContent: `Sem data definida (${sem.length})` }), ...lista(sem.map(({ x, c }) => c(x)))];
  },
  publicacoes() {
    const xs = D.publicacoes.filter(p => meu(p) && casa(p.tipo, p.cliente, p.numero, p.contraria, p.resumo, p.tribunal)).sort((a, b) => b.publicada.localeCompare(a.publicada));
    return [el("h2", { textContent: `Publicações em aberto (${xs.length})` }), ...lista(xs.map(p => cartaoPublicacao(p)))];
  },
  clientes() {
    const xs = D.clientes.filter(c => meu(c) && casa(c.nome, c.area, c.processos)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const de = new Map(D.processos.map(p => [p.numero, p]));
    return [el("h2", { textContent: `Clientes e casos (${xs.length})` }), busca || xs.length <= 80 ? "" : el("p", { className: "fraco", textContent: "Mostrando os primeiros 80. Use a busca." }),
      ...lista(xs.slice(0, busca ? 200 : 80).map(c => cartao(c.nome, [[c.area, `${c.processos.length} processo${c.processos.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")],
        lista(c.processos.map(n => { const p = de.get(n) || {}; return el("div", {}, linha("Processo", n), linha("Tribunal", p.tribunal), linha("Parte contrária", p.contraria), linha("Situação", p.situacao)); }), "Sem processo no catálogo."))))];
  },
  andamentos() {
    const xs = D.andamentos.filter(a => meu(a) && casa(a.titulo, a.cliente, a.numero, a.linhas));
    return [el("h2", { textContent: `Andamentos (${xs.length})` }), ...lista(xs.map(a => cartao([a.cliente, a.titulo].filter(Boolean).join(" · "), [[a.data && br(a.data), a.numero].filter(Boolean).join(" · ")], a.linhas.map(l => el("p", { textContent: l })))))];
  },
};
const NOMES = { agenda: "Agenda", publicacoes: "Publicações", clientes: "Clientes", andamentos: "Andamentos" };

function conteudo() { $("#conteudo").replaceChildren(...TELAS[aba]().filter(Boolean)); }

function desenhar(erro = "") {
  const horas = (Date.now() / 1000 - D.gerado) / 3600, coleta = D.coleta.ultima ? (Date.now() / 1000 - D.coleta.ultima) / 3600 : 1e9;
  $("#topo").replaceChildren(el("div", {}, el("h1", { textContent: "Lüyi" }), el("p", { textContent: `${demonstracao ? "Dados fictícios" : D.escritorio} · situação de ${momento(D.gerado)}` })),
    el("button", { textContent: "Atualizar", onclick: carregar }), el("button", { textContent: "Sair", onclick: sair }));
  $("#abas").replaceChildren(...Object.keys(TELAS).map(k => el("button", { textContent: NOMES[k], "aria-current": k === aba ? "page" : "false", onclick: () => { aba = k; busca = ""; desenhar(); scrollTo(0, 0); } })));
  const faixas = [erro, !demonstracao && horas > D.coleta.horas_alarme && `Estes dados têm ${Math.round(horas)} horas. O que mudou depois não aparece aqui.`,
    !demonstracao && (!D.coleta.em_dia || coleta > D.coleta.horas_alarme) && `A coleta de publicações não está em dia. Ausência de publicação aqui não significa que não houve publicação. ${D.coleta.alerta || ""}`, ...D.avisos];
  const campo = el("input", { type: "search", placeholder: "Buscar", "aria-label": "Buscar nesta tela", value: busca, oninput: e => { busca = e.target.value; conteudo(); } });
  const dono = el("select", { "aria-label": "Responsável", onchange: e => { quem = e.target.value; guarda.por("quem", quem); conteudo(); } },
    el("option", { value: "", textContent: "Todos" }), D.autores.map(a => el("option", { value: a, textContent: a, selected: a === quem })));
  $("#tela").replaceChildren(...faixas.filter(Boolean).map(f => el("p", { className: "faixa", textContent: f })), el("div", { className: "filtros" }, campo, dono), el("div", { id: "conteudo" }));
  conteudo();
}

// ------------------------------------------------------------------ início
quem = guarda.ler("quem") || "";
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => 0);
// Voltou ao aplicativo depois de um tempo: busca de novo, para não ler dado velho.
document.addEventListener("visibilitychange", () => { if (!document.hidden && D && Date.now() / 1000 - (D.lido || 0) > 600) { D.lido = Date.now() / 1000; carregar(); } });
try {
  const aviso = await voltaDoDropbox();
  if (aviso) telaEntrada(aviso);
  else if (acesso || guarda.ler("manter")) await carregar();
  else telaEntrada();
} catch (e) { telaEntrada(e.message === "entrar" ? "A entrada não foi concluída. Tente de novo." : e.message); }
