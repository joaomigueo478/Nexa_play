export async function requisitar(caminho, { metodo = "GET", dados, csrf } = {}) {
    const headers = { Accept: "application/json" };
    if (dados !== undefined) headers["Content-Type"] = "application/json";
    if (csrf) headers["X-CSRF-Token"] = csrf;

    let resposta;
    try {
        resposta = await fetch(caminho, {
            method: metodo,
            headers,
            body: dados === undefined ? undefined : JSON.stringify(dados)
        });
    } catch {
        throw new Error("Não foi possível conectar ao servidor. Tente novamente.");
    }

    const conteudo = await resposta.json().catch(() => null);
    if (!resposta.ok) {
        const erro = new Error(conteudo?.erro || "Não foi possível concluir a operação.");
        erro.status = resposta.status;
        throw erro;
    }
    return conteudo;
}

export function mostrarMensagem(elemento, mensagem) {
    elemento.textContent = mensagem;
    elemento.hidden = !mensagem;
}
