import { requisitar } from "./api.js";

let leitura;

export function lerSessao({ atualizar = false } = {}) {
    if (atualizar || !leitura) {
        leitura = requisitar("/api/auth/sessao");
    }
    return leitura;
}
