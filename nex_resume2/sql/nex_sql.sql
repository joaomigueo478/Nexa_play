-- NexaQuest para MySQL 8.
-- Execute o arquivo inteiro para criar ou complementar o banco nexa_play.
-- Para incluir os dados de exemplo em um banco de teste, execute antes
-- SET @nexa_demo = 1; na mesma conexão.

SET NAMES utf8mb4;

-- Estrutura original
CREATE DATABASE IF NOT EXISTS nexa_play CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE nexa_play;

CREATE TABLE IF NOT EXISTS Jogo (
    nome VARCHAR(30),
    genero VARCHAR(30),
    descricao VARCHAR(30),
    id_jogo INT PRIMARY KEY,
    plataforma VARCHAR(30)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Usuario (
    senha VARCHAR(255),
    email VARCHAR(100),
    id_usuario INT PRIMARY KEY,
    nome_jogador VARCHAR(30)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Missao (
    xp_recompensa VARCHAR(30),
    descricao VARCHAR(30),
    titulo VARCHAR(30),
    id_missao INT PRIMARY KEY
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Empresa (
    id_empresa INT PRIMARY KEY,
    descricao VARCHAR(30),
    nome VARCHAR(30),
    fk_Jogo_id_jogo INT,
    CONSTRAINT FK_Empresa_Jogo FOREIGN KEY (fk_Jogo_id_jogo) REFERENCES Jogo(id_jogo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Jornada (
    id_jornada INT PRIMARY KEY,
    descricao VARCHAR(30),
    titulo VARCHAR(30),
    fk_Missao_id_missao INT,
    CONSTRAINT FK_Jornada_Missao FOREIGN KEY (fk_Missao_id_missao) REFERENCES Missao(id_missao)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Progresso_Usuario (
    id_usuario INT,
    id_missao INT,
    status VARCHAR(30),
    iniciada_em DATETIME,
    concluida_em DATETIME,
    PRIMARY KEY (id_usuario, id_missao),
    FOREIGN KEY (id_usuario) REFERENCES Usuario(id_usuario),
    FOREIGN KEY (id_missao) REFERENCES Missao(id_missao)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS TEM (
    FK_Jornada_id_jornada INT,
    FK_Jogo_id_jogo INT,
    PRIMARY KEY (FK_Jornada_id_jornada, FK_Jogo_id_jogo),
    FOREIGN KEY (FK_Jornada_id_jornada) REFERENCES Jornada(id_jornada),
    FOREIGN KEY (FK_Jogo_id_jogo) REFERENCES Jogo(id_jogo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Tabelas complementares
CREATE TABLE IF NOT EXISTS Nivel (
    numero INT PRIMARY KEY,
    titulo VARCHAR(60) NOT NULL,
    xp_minimo INT UNSIGNED NOT NULL UNIQUE,
    CHECK (numero > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO Nivel (numero, titulo, xp_minimo) VALUES
    (1, 'Aprendiz', 0),
    (2, 'Explorador', 100),
    (3, 'Estrategista', 250),
    (4, 'Mestre', 450)
ON DUPLICATE KEY UPDATE numero = Nivel.numero;

CREATE TABLE IF NOT EXISTS Sequencia (
    entidade VARCHAR(40) PRIMARY KEY,
    ultimo_id INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO Sequencia (entidade) VALUES ('Usuario'), ('Empresa'), ('Jogo'), ('Jornada'), ('Missao')
ON DUPLICATE KEY UPDATE entidade = Sequencia.entidade;

CREATE TABLE IF NOT EXISTS Usuario_Configuracao (
    id_usuario INT PRIMARY KEY,
    papel VARCHAR(15) NOT NULL DEFAULT 'jogador',
    FOREIGN KEY (id_usuario) REFERENCES Usuario(id_usuario) ON DELETE CASCADE,
    CHECK (papel IN ('jogador', 'admin'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Jornada_Configuracao (
    id_jornada INT PRIMARY KEY,
    nivel_minimo INT NOT NULL DEFAULT 1,
    FOREIGN KEY (id_jornada) REFERENCES Jornada(id_jornada) ON DELETE CASCADE,
    FOREIGN KEY (nivel_minimo) REFERENCES Nivel(numero)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Missao_Configuracao (
    id_missao INT PRIMARY KEY,
    enunciado TEXT NOT NULL,
    FOREIGN KEY (id_missao) REFERENCES Missao(id_missao) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Progresso_Recompensa (
    id_usuario INT NOT NULL,
    id_missao INT NOT NULL,
    xp_recebido INT UNSIGNED NOT NULL,
    PRIMARY KEY (id_usuario, id_missao),
    FOREIGN KEY (id_usuario, id_missao)
        REFERENCES Progresso_Usuario(id_usuario, id_missao) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Jornada_Missao (
    id_jornada INT NOT NULL,
    id_missao INT NOT NULL,
    ordem INT NOT NULL,
    PRIMARY KEY (id_jornada, id_missao),
    UNIQUE (id_jornada, ordem),
    FOREIGN KEY (id_jornada) REFERENCES Jornada(id_jornada) ON DELETE CASCADE,
    FOREIGN KEY (id_missao) REFERENCES Missao(id_missao) ON DELETE CASCADE,
    CHECK (ordem > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Missao_Opcao (
    id_opcao INT AUTO_INCREMENT PRIMARY KEY,
    id_missao INT NOT NULL,
    texto VARCHAR(255) NOT NULL,
    correta BOOLEAN NOT NULL DEFAULT FALSE,
    ordem INT NOT NULL,
    UNIQUE (id_missao, ordem),
    FOREIGN KEY (id_missao) REFERENCES Missao(id_missao) ON DELETE CASCADE,
    CHECK (correta IN (0, 1)),
    CHECK (ordem > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Conquista (
    id_conquista INT AUTO_INCREMENT PRIMARY KEY,
    titulo VARCHAR(60) NOT NULL,
    descricao VARCHAR(255) NOT NULL,
    missoes_minimas INT UNSIGNED NOT NULL DEFAULT 0,
    jornadas_minimas INT UNSIGNED NOT NULL DEFAULT 0,
    xp_minimo INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO Conquista (
    id_conquista, titulo, descricao, missoes_minimas, jornadas_minimas, xp_minimo
) VALUES
    (1, 'Primeira missão', 'Complete sua primeira missão.', 1, 0, 0),
    (2, 'Primeira jornada', 'Complete todas as missões de uma jornada.', 0, 1, 0),
    (3, 'Explorador de XP', 'Alcance 250 XP.', 0, 0, 250)
ON DUPLICATE KEY UPDATE id_conquista = Conquista.id_conquista;

CREATE TABLE IF NOT EXISTS Usuario_Conquista (
    id_usuario INT NOT NULL,
    id_conquista INT NOT NULL,
    conquistada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id_usuario, id_conquista),
    FOREIGN KEY (id_usuario) REFERENCES Usuario(id_usuario) ON DELETE CASCADE,
    FOREIGN KEY (id_conquista) REFERENCES Conquista(id_conquista) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Compartilhamento (
    token VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    id_usuario INT NOT NULL,
    id_conquista INT NOT NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (id_usuario, id_conquista),
    FOREIGN KEY (id_usuario, id_conquista)
        REFERENCES Usuario_Conquista(id_usuario, id_conquista) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Sessao (
    token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    id_usuario INT NOT NULL,
    csrf CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    expira_em DATETIME NOT NULL,
    INDEX (expira_em),
    FOREIGN KEY (id_usuario) REFERENCES Usuario(id_usuario) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Contato (
    id_contato INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL,
    mensagem TEXT NOT NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Catálogo de demonstração
START TRANSACTION;

INSERT INTO Jogo (id_jogo, nome, genero, descricao, plataforma)
SELECT 1, 'NexaQuest', 'Educacional', 'Jogo de desafios educativos', 'Web'
WHERE @nexa_demo = 1
ON DUPLICATE KEY UPDATE id_jogo = Jogo.id_jogo;

INSERT INTO Empresa (id_empresa, nome, descricao, fk_Jogo_id_jogo)
SELECT 1, 'Nexa Play', 'Startup brasileira de jogos', 1
WHERE @nexa_demo = 1
ON DUPLICATE KEY UPDATE id_empresa = Empresa.id_empresa;

INSERT INTO Jornada (id_jornada, titulo, descricao)
SELECT id_jornada, titulo, descricao
FROM (
    SELECT 1 AS id_jornada, 'Português' AS titulo, 'Ortografia e concordância' AS descricao
    UNION ALL SELECT 2, 'Matemática', 'Proporções e porcentagens'
    UNION ALL SELECT 3, 'História', 'História do Brasil'
    UNION ALL SELECT 4, 'Biologia', 'Energia dos seres vivos'
) AS exemplos
WHERE @nexa_demo = 1
ON DUPLICATE KEY UPDATE id_jornada = Jornada.id_jornada;

INSERT INTO Jornada_Configuracao (id_jornada, nivel_minimo)
SELECT id_jornada, nivel_minimo
FROM (
    SELECT 1 AS id_jornada, 1 AS nivel_minimo
    UNION ALL SELECT 2, 2
    UNION ALL SELECT 3, 3
    UNION ALL SELECT 4, 4
) AS exemplos
WHERE @nexa_demo = 1
ON DUPLICATE KEY UPDATE id_jornada = Jornada_Configuracao.id_jornada;

INSERT INTO Missao (id_missao, titulo, descricao, xp_recompensa)
SELECT id_missao, titulo, descricao, xp_recompensa
FROM (
    SELECT 1 AS id_missao, 'Porquês no dia a dia' AS titulo, 'Explique um motivo' AS descricao, '60' AS xp_recompensa
    UNION ALL SELECT 2, 'Concordância verbal', 'Relacione o verbo e o sujeito', '60'
    UNION ALL SELECT 3, 'Receita em proporção', 'Ajuste os ingredientes', '80'
    UNION ALL SELECT 4, 'Desconto na prática', 'Calcule o preço com desconto', '80'
    UNION ALL SELECT 5, 'Independência do Brasil', 'Explore a linha do tempo', '170'
    UNION ALL SELECT 6, 'Energia das plantas', 'Investigue a fotossíntese', '100'
) AS exemplos
WHERE @nexa_demo = 1
ON DUPLICATE KEY UPDATE id_missao = Missao.id_missao;

INSERT INTO Missao_Configuracao (id_missao, enunciado)
SELECT id_missao, enunciado
FROM (
    SELECT 1 AS id_missao, 'Qual opção completa a frase “Eu trouxe o guarda-chuva ___ ia chover”?' AS enunciado
    UNION ALL SELECT 2, 'Qual frase apresenta concordância verbal correta?'
    UNION ALL SELECT 3, 'Uma receita para 4 pessoas usa 200 gramas de farinha. Quantos gramas serão necessários para 6 pessoas?'
    UNION ALL SELECT 4, 'Um livro custa R$ 50. Com um desconto de 20%, qual é o preço final?'
    UNION ALL SELECT 5, 'Em que ano foi proclamada a independência do Brasil?'
    UNION ALL SELECT 6, 'Qual processo usa energia luminosa para produzir açúcares nas plantas?'
) AS exemplos
WHERE @nexa_demo = 1
ON DUPLICATE KEY UPDATE id_missao = Missao_Configuracao.id_missao;

INSERT INTO TEM (FK_Jornada_id_jornada, FK_Jogo_id_jogo)
SELECT FK_Jornada_id_jornada, FK_Jogo_id_jogo
FROM (
    SELECT 1 AS FK_Jornada_id_jornada, 1 AS FK_Jogo_id_jogo
    UNION ALL SELECT 2, 1
    UNION ALL SELECT 3, 1
    UNION ALL SELECT 4, 1
) AS exemplos
WHERE @nexa_demo = 1
ON DUPLICATE KEY UPDATE FK_Jornada_id_jornada = TEM.FK_Jornada_id_jornada;

INSERT INTO Jornada_Missao (id_jornada, id_missao, ordem)
SELECT id_jornada, id_missao, ordem
FROM (
    SELECT 1 AS id_jornada, 1 AS id_missao, 1 AS ordem
    UNION ALL SELECT 1, 2, 2
    UNION ALL SELECT 2, 3, 1
    UNION ALL SELECT 2, 4, 2
    UNION ALL SELECT 3, 5, 1
    UNION ALL SELECT 4, 6, 1
) AS exemplos
WHERE @nexa_demo = 1
ON DUPLICATE KEY UPDATE id_missao = Jornada_Missao.id_missao;

INSERT INTO Missao_Opcao (id_opcao, id_missao, texto, correta, ordem)
SELECT id_opcao, id_missao, texto, correta, ordem
FROM (
    SELECT 1 AS id_opcao, 1 AS id_missao, 'Porque' AS texto, TRUE AS correta, 1 AS ordem
    UNION ALL SELECT 2, 1, 'Por que', FALSE, 2
    UNION ALL SELECT 3, 1, 'Por quê', FALSE, 3
    UNION ALL SELECT 4, 2, 'Os atletas chegou cedo.', FALSE, 1
    UNION ALL SELECT 5, 2, 'Os atletas chegaram cedo.', TRUE, 2
    UNION ALL SELECT 6, 2, 'O atleta chegaram cedo.', FALSE, 3
    UNION ALL SELECT 7, 3, '250 gramas', FALSE, 1
    UNION ALL SELECT 8, 3, '400 gramas', FALSE, 2
    UNION ALL SELECT 9, 3, '300 gramas', TRUE, 3
    UNION ALL SELECT 10, 4, 'R$ 40', TRUE, 1
    UNION ALL SELECT 11, 4, 'R$ 30', FALSE, 2
    UNION ALL SELECT 12, 4, 'R$ 45', FALSE, 3
    UNION ALL SELECT 13, 5, '1889', FALSE, 1
    UNION ALL SELECT 14, 5, '1822', TRUE, 2
    UNION ALL SELECT 15, 5, '1500', FALSE, 3
    UNION ALL SELECT 16, 6, 'Fermentação', FALSE, 1
    UNION ALL SELECT 17, 6, 'Respiração celular', FALSE, 2
    UNION ALL SELECT 18, 6, 'Fotossíntese', TRUE, 3
) AS exemplos
WHERE @nexa_demo = 1
ON DUPLICATE KEY UPDATE id_opcao = Missao_Opcao.id_opcao;

COMMIT;
SET @nexa_demo = NULL;
