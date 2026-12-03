---
title: Assistente do Professor
emoji: 📚
colorFrom: green
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
---

# Assistente do Professor

Aplicativo web para professores do Ensino Fundamental. Você envia fotos das páginas
do capítulo do livro e escolhe o que quer:

| Opção | O que gera |
|---|---|
| **Formatação de aula** | Plano de aula completo: objetivos, BNCC, etapas com tempo, recursos, avaliação, tarefa e adaptações para inclusão |
| **Material para o quadro** | Resumo organizado para escrever na lousa + exercícios para os alunos copiarem |
| **Criação de prova** | Prova em **Word (.docx)**, já baixada automaticamente |

Opções da prova: quantidade de questões (1 a 40), nível (fácil, médio, difícil ou misto),
tipos de questão (múltipla escolha, V ou F, dissertativa, completar), cabeçalho com escola,
professor e turma, valor total (a nota é dividida entre as questões), **versões A/B/C**
com questões e alternativas embaralhadas contra cola, e gabarito no final com o que cada
questão avalia e critérios de correção das dissertativas.

Todos os materiais podem ser baixados em Word ou impressos. Os últimos 15 ficam salvos
no navegador, em "Gerados recentemente".

## Como rodar

Você precisa do Python 3.10 ou mais novo e de uma conta na API da Anthropic
(https://platform.claude.com).

```bash
pip install -r requirements.txt
```

Faça login na API pelo navegador com `ant auth login`, ou defina uma chave:

```bash
export ANTHROPIC_API_KEY="sua-chave"
```

```bash
uvicorn app:app --host 0.0.0.0 --port 8000
```

Abra http://localhost:8000. No celular, conectado na mesma rede Wi-Fi, use
`http://IP-DO-COMPUTADOR:8000`.

## Colocar online no Hugging Face Spaces

1. Em huggingface.co, crie um Space com o SDK **Docker** (modelo em branco).
2. Envie todos os arquivos deste projeto ao Space (**Files → Add file → Upload files**).
3. Em **Settings → Variables and secrets**, crie dois **Secrets**:
   - `ANTHROPIC_API_KEY`: a chave da API da Anthropic
   - `APP_SENHA`: a senha que os professores vão digitar para usar o app
4. Aguarde a instalação. O app fica disponível em `https://USUARIO-NOME-DO-SPACE.hf.space`.

Sem `APP_SENHA`, qualquer pessoa com o endereço pode usar o app e gastar seus créditos.

## Arquivos

- `app.py`: servidor web (rotas `/api/plano`, `/api/quadro`, `/api/prova`, `/api/word/{tipo}`)
- `ia.py`: envio das fotos ao Claude e as instruções pedagógicas
- `word.py`: geração dos arquivos .docx
- `static/index.html`: a tela do aplicativo

## Custos

Cada geração é uma chamada ao modelo Claude Opus 5.5 com as fotos. As fotos são
reduzidas antes do envio para economizar. Se o modelo recusar um pedido por engano,
a API tenta automaticamente outro modelo (o recurso "fallbacks").
