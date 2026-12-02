import { mostrarMensagem, requisitar } from "./api.js";

const parametros = new URLSearchParams(location.search);
const entrando = parametros.get("modo") === "entrar";
const voltarParaAtividade = parametros.get("retorno") === "atividade";
const destino = voltarParaAtividade ? "/atividade.html" : "/usuario.html";
const painel = document.querySelector(".formulario-conteudo");
const cadastro = document.querySelector("#form-cadastro");
const status = document.querySelector("#status-autenticacao");
const troca = painel.querySelector(".login");

if (entrando) {
    document.title = "Login | Nexa Play";
    painel.querySelector("h2").textContent = "Entre na sua conta";
    painel.querySelector(".descricao").textContent = "Acesse suas jornadas e acompanhe sua evolução.";
    cadastro.replaceWith(document.querySelector("#modelo-login").content.cloneNode(true));

    const linkCadastro = document.createElement("a");
    linkCadastro.href = voltarParaAtividade ? "/inscricao.html?retorno=atividade" : "/inscricao.html";
    linkCadastro.textContent = "Crie sua conta";
    troca.replaceChildren("Ainda não tem uma conta? ", linkCadastro);
} else if (voltarParaAtividade) {
    troca.querySelector("a").href = "/inscricao.html?modo=entrar&retorno=atividade";
}

const formulario = painel.querySelector("form");
const botao = formulario.querySelector('button[type="submit"]');

formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    botao.disabled = true;
    mostrarMensagem(status, "");

    const dados = Object.fromEntries(new FormData(formulario));
    if (!entrando) dados.privacidade = Boolean(dados.privacidade);

    try {
        await requisitar(formulario.action, { metodo: "POST", dados });
        location.assign(destino);
    } catch (erro) {
        mostrarMensagem(status, erro.message);
        botao.disabled = false;
    }
});
