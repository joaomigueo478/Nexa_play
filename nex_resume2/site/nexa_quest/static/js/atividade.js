import { mostrarMensagem, requisitar } from "./api.js";
import { lerSessao } from "./sessao.js";

const login = "/inscricao.html?modo=entrar&retorno=atividade";
const progresso = document.querySelector("#progresso");
const barra = document.querySelector("#barra-progresso");
const meta = document.querySelector("#meta-xp");
const jornadas = document.querySelector("#jornadas");
const conquistas = document.querySelector("#conquistas");
const listaConquistas = document.querySelector("#lista-conquistas");
const status = document.querySelector("#status-atividade");
const dialogo = document.querySelector("#dialogo-missao");
const formulario = document.querySelector("#form-resposta");
const opcoes = document.querySelector("#opcoes");
const statusResposta = document.querySelector("#status-resposta");
const enviar = document.querySelector("#enviar-resposta");
const fechar = document.querySelector("#fechar-missao");
const dialogoCompartilhar = document.querySelector("#dialogo-compartilhar");
const linkCompartilhar = document.querySelector("#link-compartilhamento");
const statusCompartilhar = document.querySelector("#status-compartilhamento");

let sessao;
let missaoAtual;
let carregandoMissao = false;
let enviandoResposta = false;

function elemento(tag, texto = "", classe = "") {
    const node = document.createElement(tag);
    node.textContent = texto;
    if (classe) node.className = classe;
    return node;
}

function exibirErro(erro, destino = status) {
    if (erro.status === 401) {
        location.replace(login);
        return;
    }
    mostrarMensagem(destino, erro.message);
}

function exibirNivel(painel) {
    const { nivel, xp, proximo_nivel: proximo } = painel;
    document.querySelector("#nivel").textContent = `Nível ${nivel.numero} · ${nivel.titulo}`;
    document.querySelector("#xp").textContent = `${xp} XP acumulados`;
    meta.hidden = !proximo;
    barra.hidden = !proximo;
    if (proximo) {
        meta.textContent = `Faltam ${proximo.xp_minimo - xp} XP para o nível ${proximo.numero}.`;
        barra.max = proximo.xp_minimo - nivel.xp_minimo;
        barra.value = xp - nivel.xp_minimo;
    }
    progresso.hidden = false;
}

function montarJornada(jornada) {
    const cartao = elemento("details", "", "cartao");
    cartao.open = !jornada.bloqueada && !jornada.concluida;
    cartao.append(elemento("summary", jornada.titulo));

    if (jornada.descricao) cartao.append(elemento("p", jornada.descricao));
    if (jornada.jogos.length) {
        cartao.append(elemento("p", `Jogos: ${jornada.jogos.map(jogo => jogo.nome).join(", ")}`));
    }

    if (jornada.bloqueada) {
        cartao.append(elemento("p", `Desbloqueia no nível ${jornada.nivel_minimo}.`));
        return cartao;
    }

    if (jornada.concluida) cartao.append(elemento("p", "Jornada concluída"));

    const lista = elemento("ul", "", "missoes");
    for (const missao of jornada.missoes) {
        const item = elemento("li", "", "missao");
        const texto = elemento("div");
        const estado = elemento("p");
        const botao = elemento("button");
        botao.type = "button";
        botao.dataset.missao = `${jornada.id_jornada}-${missao.id_missao}`;
        texto.append(elemento("h3", missao.titulo));
        if (missao.descricao) texto.append(elemento("p", missao.descricao));
        texto.append(estado);
        item.append(texto, botao);
        lista.append(item);
        atualizarMissao(missao, estado, botao);
        botao.addEventListener("click", () => abrirMissao(jornada, missao, estado, botao));
    }

    cartao.append(jornada.missoes.length ? lista : elemento("p", "Nenhuma missão disponível."));
    return cartao;
}

function atualizarMissao(missao, estado, botao) {
    const concluida = missao.status === "concluida";
    const emAndamento = missao.status === "em_andamento";
    const progressoTexto = concluida ? "Concluída" : emAndamento ? "Em andamento" : "Por iniciar";
    estado.textContent = `${progressoTexto} · ${missao.xp_recompensa} XP`;
    botao.textContent = concluida ? "Rever missão" : emAndamento ? "Continuar missão" : "Iniciar missão";
    botao.setAttribute("aria-label", `${botao.textContent}: ${missao.titulo}`);
}

function montarConquista(conquista) {
    const cartao = elemento("article", "", "cartao");
    const botao = elemento("button", "Compartilhar");
    botao.type = "button";
    botao.setAttribute("aria-label", `Compartilhar ${conquista.titulo}`);
    botao.addEventListener("click", () => compartilhar(conquista, botao));

    cartao.append(elemento("h3", conquista.titulo));
    if (conquista.descricao) cartao.append(elemento("p", conquista.descricao));
    cartao.append(botao);
    return cartao;
}

async function carregarPainel() {
    const painel = await requisitar("/api/me/painel");
    exibirNivel(painel);
    jornadas.replaceChildren(...painel.jornadas.map(montarJornada));
    if (!painel.jornadas.length) jornadas.append(elemento("p", "Nenhuma jornada disponível."));

    listaConquistas.replaceChildren(...painel.conquistas.map(montarConquista));
    if (!painel.conquistas.length) listaConquistas.append(elemento("p", "Você ainda não ganhou conquistas."));
    conquistas.hidden = false;
    mostrarMensagem(status, "");
}

function apresentarMissao(detalhes) {
    document.querySelector("#titulo-missao").textContent = detalhes.titulo;
    document.querySelector("#descricao-missao").textContent = detalhes.descricao;
    document.querySelector("#enunciado").textContent = detalhes.enunciado || "Nenhuma pergunta cadastrada.";
    opcoes.replaceChildren(elemento("legend", "Escolha uma resposta"));

    detalhes.opcoes.forEach((opcao, indice) => {
        const rotulo = elemento("label", "", "opcao");
        const radio = elemento("input");
        radio.type = "radio";
        radio.name = "opcao";
        radio.value = indice;
        radio.required = true;
        rotulo.append(radio, elemento("span", opcao.texto));
        opcoes.append(rotulo);
    });

    const concluida = detalhes.status === "concluida";
    opcoes.disabled = concluida;
    opcoes.hidden = !detalhes.opcoes.length;
    enviar.hidden = concluida || !detalhes.opcoes.length;
    mostrarMensagem(statusResposta, concluida ? "Missão concluída." : "");
}

async function abrirMissao(jornada, missao, estado, botao) {
    if (carregandoMissao) return;
    carregandoMissao = true;
    botao.disabled = true;
    mostrarMensagem(status, "");
    const caminho = `/api/jornadas/${jornada.id_jornada}/missoes/${missao.id_missao}`;

    try {
        const detalhes = await requisitar(caminho);
        if (detalhes.status !== "concluida" && detalhes.opcoes.length) {
            const inicio = await requisitar(`${caminho}/iniciar`, { metodo: "POST", csrf: sessao.csrf });
            detalhes.status = inicio.status;
        }
        missao.status = detalhes.status;
        atualizarMissao(missao, estado, botao);
        missaoAtual = { caminho, detalhes, chave: botao.dataset.missao };
        apresentarMissao(detalhes);
        dialogo.showModal();
    } catch (erro) {
        exibirErro(erro);
    } finally {
        botao.disabled = false;
        carregandoMissao = false;
    }
}

formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!missaoAtual || enviandoResposta) return;
    const indice = new FormData(formulario).get("opcao");
    if (indice === null) return;
    const { caminho, detalhes } = missaoAtual;
    enviandoResposta = true;
    enviar.disabled = true;
    fechar.disabled = true;

    try {
        const resultado = await requisitar(`${caminho}/responder`, {
            metodo: "POST",
            dados: { opcao: detalhes.opcoes[indice].id },
            csrf: sessao.csrf
        });

        if (!resultado.correta && resultado.status !== "concluida") {
            mostrarMensagem(statusResposta, "Resposta incorreta. Tente novamente.");
            return;
        }

        const recompensa = resultado.xp_recebido ? ` Você ganhou ${resultado.xp_recebido} XP.` : "";
        opcoes.disabled = true;
        enviar.hidden = true;
        mostrarMensagem(statusResposta, `Missão concluída.${recompensa}`);
        await carregarPainel().catch(exibirErro);
    } catch (erro) {
        exibirErro(erro, statusResposta);
    } finally {
        enviandoResposta = false;
        enviar.disabled = false;
        fechar.disabled = false;
    }
});

fechar.addEventListener("click", () => dialogo.close());
dialogo.addEventListener("cancel", (evento) => {
    if (enviandoResposta) evento.preventDefault();
});
dialogo.addEventListener("close", () => {
    if (missaoAtual) {
        const botao = jornadas.querySelector(`[data-missao="${missaoAtual.chave}"]`);
        const jornada = botao?.closest("details");
        if (jornada && !jornada.open) jornada.querySelector("summary").focus();
        else botao?.focus();
    }
    missaoAtual = null;
});

async function compartilhar(conquista, botao) {
    botao.disabled = true;
    mostrarMensagem(status, "");
    try {
        const dados = await requisitar(`/api/me/conquistas/${conquista.id_conquista}/compartilhamentos`, {
            metodo: "POST",
            csrf: sessao.csrf
        });
        linkCompartilhar.value = new URL(dados.url, location.href).href;
        mostrarMensagem(statusCompartilhar, "");
        dialogoCompartilhar.showModal();
    } catch (erro) {
        exibirErro(erro);
    } finally {
        botao.disabled = false;
    }
}

document.querySelector("#fechar-compartilhamento").addEventListener("click", () => dialogoCompartilhar.close());
document.querySelector("#copiar-link").addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(linkCompartilhar.value);
        mostrarMensagem(statusCompartilhar, "Link copiado.");
    } catch {
        linkCompartilhar.focus();
        linkCompartilhar.select();
        mostrarMensagem(statusCompartilhar, "Copie o endereço selecionado.");
    }
});

async function iniciar() {
    sessao = await lerSessao();
    if (!sessao.usuario) {
        location.replace(login);
        return;
    }
    await carregarPainel();
}

iniciar().catch(exibirErro);
