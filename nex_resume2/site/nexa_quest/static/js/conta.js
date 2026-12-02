import { mostrarMensagem, requisitar } from "./api.js";
import { lerSessao } from "./sessao.js";

const status = document.querySelector("#status-conta");
const nomeUsuario = document.querySelector("#nome-usuario");
const emailUsuario = document.querySelector("#email-usuario");
const avatarIniciais = document.querySelector("#avatar-iniciais");
const botaoSair = document.querySelector("#sair-conta");
const dialogoNome = document.querySelector("#dialogo-nome");
const dialogoSenha = document.querySelector("#dialogo-senha");
const formNome = document.querySelector("#form-nome");
const formSenha = document.querySelector("#form-senha");
const feedbackNome = document.querySelector("#feedback-nome");
const feedbackSenha = document.querySelector("#feedback-senha");
const login = "/inscricao.html?modo=entrar";
let sessao;

function mostrarUsuario(usuario) {
    const nome = usuario.nome_jogador ?? "";
    nomeUsuario.textContent = nome;
    emailUsuario.textContent = usuario.email;
    if (avatarIniciais) {
        const partes = nome.trim().split(/\s+/);
        const nomes = partes.length > 1 ? [partes[0], partes.at(-1)] : partes;
        avatarIniciais.textContent = nomes.map((nome) => [...nome][0] || "").join("").toUpperCase();
    }
}

function estadoJornada(jornada) {
    if (jornada.bloqueada) return { tipo: "bloqueada", texto: `Desbloqueia no nível ${jornada.nivel_minimo}` };
    if (jornada.concluida) return { tipo: "concluida", texto: "Concluída" };
    if (!jornada.missoes.length) return { tipo: "sem-missoes", texto: "Sem missões" };
    if (jornada.missoes.some((missao) => missao.status !== "pendente")) {
        return { tipo: "andamento", texto: "Em andamento" };
    }
    return { tipo: "disponivel", texto: "Disponível" };
}

function montarJornada(jornada) {
    const item = document.createElement("li");
    const titulo = document.createElement("strong");
    const estado = document.createElement("span");
    const { tipo, texto } = estadoJornada(jornada);
    titulo.textContent = jornada.titulo;
    estado.textContent = texto;
    estado.dataset.estado = tipo;
    item.append(titulo, estado);
    return item;
}

async function carregarConta() {
    sessao = await lerSessao();
    const { usuario } = sessao;
    if (!usuario) {
        location.replace(login);
        return;
    }

    mostrarUsuario(usuario);
    document.querySelector("#perfil").hidden = false;
    document.querySelector("#configuracoes-conta").hidden = false;
    botaoSair.hidden = false;
    mostrarMensagem(status, "");

    const painel = await requisitar("/api/me/painel");
    const lista = document.querySelector("#lista-jornadas-conta");
    lista.replaceChildren(...painel.jornadas.map(montarJornada));
    lista.hidden = !painel.jornadas.length;
    document.querySelector("#jornada-vazia").hidden = Boolean(painel.jornadas.length);

    document.querySelector("#jornada-conta").hidden = false;
}

function prepararFechamento(dialogo, formulario, feedback) {
    for (const botao of dialogo.querySelectorAll("button[data-fechar]")) {
        botao.addEventListener("click", () => dialogo.close());
    }
    dialogo.addEventListener("cancel", (evento) => {
        if (formulario.getAttribute("aria-busy") === "true") evento.preventDefault();
    });
    dialogo.addEventListener("close", () => {
        formulario.reset();
        mostrarMensagem(feedback, "");
    });
}

async function salvarAlteracao(dialogo, formulario, feedback, dados, mensagem) {
    if (formulario.getAttribute("aria-busy") === "true") return;

    const controles = dialogo.querySelectorAll("input, button");
    formulario.setAttribute("aria-busy", "true");
    for (const controle of controles) controle.disabled = true;
    mostrarMensagem(feedback, "");
    mostrarMensagem(status, "");

    try {
        const usuario = await requisitar("/api/usuarios/me", { metodo: "PATCH", dados, csrf: sessao.csrf });
        sessao.usuario = usuario;
        mostrarUsuario(usuario);
        dialogo.close();
        mostrarMensagem(status, mensagem);
    } catch (erro) {
        if (erro.status === 401) location.replace(login);
        else mostrarMensagem(feedback, erro.message);
    } finally {
        formulario.removeAttribute("aria-busy");
        for (const controle of controles) controle.disabled = false;
    }
}

prepararFechamento(dialogoNome, formNome, feedbackNome);
prepararFechamento(dialogoSenha, formSenha, feedbackSenha);

document.querySelector("#editar-nome").addEventListener("click", () => {
    formNome.elements.nome_jogador.value = sessao.usuario.nome_jogador;
    dialogoNome.showModal();
});

document.querySelector("#alterar-senha").addEventListener("click", () => dialogoSenha.showModal());

formNome.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const campo = formNome.elements.nome_jogador;
    const nome = campo.value.trim();
    if (!nome) {
        mostrarMensagem(feedbackNome, "Informe seu nome.");
        campo.focus();
        return;
    }
    salvarAlteracao(dialogoNome, formNome, feedbackNome, { nome_jogador: nome }, "Nome atualizado.");
});

formSenha.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const { senha_atual: atual, nova_senha: nova, confirmacao } = formSenha.elements;
    if (nova.value !== confirmacao.value) {
        mostrarMensagem(feedbackSenha, "A confirmação deve ser igual à nova senha.");
        confirmacao.focus();
        return;
    }
    salvarAlteracao(dialogoSenha, formSenha, feedbackSenha, {
        senha_atual: atual.value,
        nova_senha: nova.value
    }, "Senha alterada.");
});

carregarConta().catch((erro) => {
    if (erro.status === 401) location.replace(login);
    else mostrarMensagem(status, erro.message);
});

botaoSair.addEventListener("click", async () => {
    botaoSair.disabled = true;
    try {
        await requisitar("/api/auth/logout", { metodo: "POST", csrf: sessao.csrf });
        location.replace(login);
    } catch (erro) {
        if (erro.status === 401) location.replace(login);
        else {
            mostrarMensagem(status, erro.message);
            botaoSair.disabled = false;
        }
    }
});
