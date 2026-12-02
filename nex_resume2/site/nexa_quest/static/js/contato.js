import { mostrarMensagem, requisitar } from "./api.js";

const formulario = document.querySelector("#form-contato");
const status = document.querySelector("#status-contato");
const botao = formulario.querySelector('button[type="submit"]');

formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    botao.disabled = true;
    mostrarMensagem(status, "");

    try {
        const dados = Object.fromEntries(new FormData(formulario));
        await requisitar(formulario.action, { metodo: "POST", dados });
        formulario.reset();
        mostrarMensagem(status, "Sua mensagem foi recebida.");
    } catch (erro) {
        mostrarMensagem(status, erro.message);
    } finally {
        botao.disabled = false;
    }
});
