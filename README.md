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

## Colocar online de graça (Streamlit Community Cloud)

1. Entre em https://share.streamlit.io com a sua conta do GitHub.
2. Clique em **Create app** e escolha **Deploy a public app from GitHub**.
3. Selecione o repositório `assistente-professor`, a branch `main` e o arquivo `streamlit_app.py`.
4. Em **Advanced settings → Secrets**, cole (com a sua chave e a sua senha):

   ```toml
   ANTHROPIC_API_KEY = "sua-chave"
   APP_SENHA = "senha-dos-professores"
   ```

5. Clique em **Deploy**. O app fica num endereço como `https://assistente-professor.streamlit.app`.

Sem `APP_SENHA`, qualquer pessoa com o endereço pode usar o app e gastar seus créditos.

Para rodar a versão Streamlit no computador: `streamlit run streamlit_app.py`.

## Arquivos

- `streamlit_app.py`: versão Streamlit (a usada online)
- `app.py`: versão alternativa com FastAPI (rotas `/api/plano`, `/api/quadro`, `/api/prova`, `/api/word/{tipo}`)
- `ia.py`: envio das fotos ao Claude e as instruções pedagógicas
- `word.py`: geração dos arquivos .docx
- `static/index.html`: a tela do aplicativo

## Custos

Cada geração é uma chamada ao modelo Claude Opus 5.5 com as fotos. As fotos são
reduzidas antes do envio para economizar. Se o modelo recusar um pedido por engano,
a API tenta automaticamente outro modelo (o recurso "fallbacks").

## Outro aplicativo neste repositório

- [`conversor-dwg-kml/`](conversor-dwg-kml/README.md): converte desenhos DWG em KML para o Google Earth, direto no navegador
