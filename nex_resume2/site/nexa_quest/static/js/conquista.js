import { mostrarMensagem, requisitar } from "./api.js";

const status = document.querySelector("#status-conquista");
const token = new URLSearchParams(location.search).get("token");

async function exibirConquista() {
    if (!token) {
        mostrarMensagem(status, "Link da conquista inválido.");
        return;
    }

    const conquista = await requisitar(`/api/compartilhamentos/${encodeURIComponent(token)}`);
    document.querySelector("#titulo-conquista").textContent = conquista.titulo;
    document.querySelector("#descricao-conquista").textContent = conquista.descricao;
    document.querySelector("#jogador-conquista").textContent = `Conquistada por ${conquista.nome_jogador}.`;
    document.querySelector("#conquista").hidden = false;
    mostrarMensagem(status, "");
}

exibirConquista().catch((erro) => mostrarMensagem(status, erro.message));
