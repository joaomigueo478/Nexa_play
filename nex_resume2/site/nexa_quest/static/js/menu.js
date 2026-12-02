(() => {
    const menu = document.querySelector("nexa-menu");
    if (!menu) return;
    const pagina = menu.dataset.pagina;
    const links = [
        { pagina: "inicio", texto: "Início", href: "inicio.html", icone: "⌂" },
        { pagina: "produto", texto: "Produtos", href: "produto.html", icone: "▦" },
        { pagina: "sobre", texto: "Sobre nós", href: "sobre.html", icone: "✧" },
        { pagina: "beneficios", texto: "Benefícios", href: "beneficios.html", icone: "◈" },
        { pagina: "login", texto: "Login", href: "inscricao.html?modo=entrar" }
    ];
    const conta = { pagina: "conta", texto: "Minha conta", href: "usuario.html", icone: "♙" };
    const marca = `
        <a href="inicio.html" class="nexa-marca" aria-label="Nexa Play - início">
            <img src="../static/img/logo-nexa-play-clara.svg" alt="" width="150" height="26">
        </a>`;

    menu.innerHTML = `
        <header class="nexa-topo" id="topo">
            ${marca}
            <nav class="nexa-navegacao" id="navegacao" aria-label="Navegação principal"></nav>
            <button class="nexa-botao-menu" id="botaoMenu" type="button" aria-label="Abrir menu"
                    aria-expanded="false" aria-controls="painelLateral" aria-haspopup="dialog">☰</button>
        </header>
        <dialog class="nexa-painel-menu" id="painelLateral" aria-label="Menu principal">
            <div class="nexa-menu-conteudo">
                <div class="nexa-menu-cabecalho">
                    ${marca}
                    <button class="nexa-fechar-menu" type="button" aria-label="Fechar menu"
                            data-fechar-menu autofocus>×</button>
                </div>
                <nav class="nexa-menu-links" aria-label="Navegação principal"></nav>
                <div class="nexa-menu-mascote">
                    <img src="/static/img/camaleao.png" alt="" loading="lazy" width="145" height="145">
                    <strong>APRENDA. JOGUE. EVOLUA.</strong>
                </div>
            </div>
        </dialog>`;

    const topo = menu.querySelector("#topo");
    const painel = menu.querySelector("#painelLateral");
    const botao = menu.querySelector("#botaoMenu");
    const mobile = window.matchMedia("(max-width: 1024px)");

    function configurarLink(a, dados, comIcone) {
        a.href = dados.href;
        if (dados.pagina === pagina) a.setAttribute("aria-current", "page");
        else a.removeAttribute("aria-current");
        a.replaceChildren();
        if (comIcone || dados.pagina === "login") {
            const icone = document.createElement("span");
            icone.setAttribute("aria-hidden", "true");
            if (dados.pagina === "login") icone.className = "nexa-icone-login";
            else icone.textContent = dados.icone;
            a.append(icone);
        }
        a.append(dados.texto);
    }

    function preencherNavegacao(navegacao, comIcone) {
        for (const dados of links) {
            const link = document.createElement("a");
            configurarLink(link, dados, comIcone);
            navegacao.append(link);
        }
    }

    const navegacao = menu.querySelector("#navegacao");
    const navegacaoLateral = menu.querySelector(".nexa-menu-links");
    preencherNavegacao(navegacao, false);
    preencherNavegacao(navegacaoLateral, true);

    if (location.protocol !== "file:") {
        const linkConta = navegacao.lastElementChild;
        const linkContaLateral = navegacaoLateral.lastElementChild;
        const moduloSessao = import("./sessao.js");
        const acoes = [...document.querySelectorAll("[data-acao-jornada]")].map(link => ({
            link, destino: link.getAttribute("href"), rotulo: link.textContent
        }));

        async function atualizarNavegacao(atualizar = false) {
            linkConta.style.visibility = "hidden";
            linkContaLateral.style.visibility = "hidden";
            for (const { link } of acoes) link.style.visibility = "hidden";
            let sessao;
            try {
                const { lerSessao } = await moduloSessao;
                sessao = await lerSessao({ atualizar });
            } catch {
                sessao = null;
            }

            const destinoConta = sessao && !sessao.usuario ? links.at(-1) : conta;
            configurarLink(linkConta, destinoConta, false);
            configurarLink(linkContaLateral, destinoConta, true);
            linkConta.style.removeProperty("visibility");
            linkContaLateral.style.removeProperty("visibility");

            for (const { link, destino, rotulo } of acoes) {
                link.href = sessao?.usuario ? "/atividade.html" : destino;
                if (link.dataset.rotuloSessao) {
                    link.textContent = sessao?.usuario ? link.dataset.rotuloSessao : rotulo;
                }
                link.style.removeProperty("visibility");
            }
        }

        atualizarNavegacao();
        window.addEventListener("pageshow", evento => {
            if (!evento.persisted) return;
            if (["login", "conta", "atividade"].includes(pagina)) location.reload();
            else atualizarNavegacao(true);
        });
    }

    botao.addEventListener("click", () => {
        if (!mobile.matches) return;
        painel.showModal();
        botao.setAttribute("aria-expanded", "true");
        botao.setAttribute("aria-label", "Fechar menu");
    });

    painel.addEventListener("click", (evento) => {
        if (evento.target === painel || evento.target.closest("[data-fechar-menu], a")) painel.close();
    });

    painel.addEventListener("close", () => {
        botao.setAttribute("aria-expanded", "false");
        botao.setAttribute("aria-label", "Abrir menu");
    });

    mobile.addEventListener("change", () => {
        if (!mobile.matches && painel.open) painel.close();
    });

    function atualizarSombra() {
        topo.classList.toggle("scrolled", window.scrollY > 20);
    }

    window.addEventListener("scroll", atualizarSombra, { passive: true });
    atualizarSombra();
})();
