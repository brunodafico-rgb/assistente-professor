"""Assistente do Professor — versão Streamlit (para publicar grátis no Streamlit Community Cloud)."""
import os
import secrets
import string

import streamlit as st

# Os "Secrets" do Streamlit Cloud viram variáveis de ambiente (sempre com o valor mais recente).
try:
    for chave in ("ANTHROPIC_API_KEY", "APP_SENHA"):
        if chave in st.secrets:
            os.environ[chave] = str(st.secrets[chave]).strip().strip('"').strip()
except FileNotFoundError:  # rodando sem secrets.toml
    pass

import ia  # noqa: E402
import word  # noqa: E402

# Se a chave mudou nos Secrets, recria o cliente da IA sem precisar reiniciar o app.
_chave = os.environ.get("ANTHROPIC_API_KEY", "")
if _chave and st.session_state.get("_chave_usada") != _chave:
    ia.client = ia.anthropic.Anthropic(api_key=_chave)
    st.session_state._chave_usada = _chave

st.set_page_config(page_title="Assistente do Professor", page_icon="📚", layout="centered")
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
LETRAS = string.ascii_lowercase

# ---------------- senha ----------------
SENHA = os.environ.get("APP_SENHA", "")
if SENHA and not st.session_state.get("liberado"):
    st.title("📚 Assistente do Professor")
    digitada = st.text_input("Senha de acesso", type="password")
    if st.button("Entrar", type="primary"):
        if secrets.compare_digest(digitada.encode(), SENHA.encode()):
            st.session_state.liberado = True
            st.rerun()
        else:
            st.error("Senha incorreta.")
    st.stop()

if not _chave.startswith("sk-ant-"):
    st.warning("A chave da API parece incorreta: ela deve começar com sk-ant-. "
               "Confira ANTHROPIC_API_KEY em Manage app → Settings → Secrets.")

# ---------------- entrada ----------------
st.title("📚 Assistente do Professor")
st.caption("Fotografe o capítulo do livro e gere plano de aula, material para o quadro ou prova em Word.")

fotos = st.file_uploader("1. Fotos das páginas do capítulo (até 20)", type=["jpg", "jpeg", "png", "webp", "heic"],
                         accept_multiple_files=True)
if fotos:
    st.image([f.getvalue() for f in fotos[:20]], width=90, caption=[f"pág. {i+1}" for i in range(len(fotos[:20]))])

c1, c2 = st.columns(2)
disciplina = c1.text_input("Disciplina", placeholder="Ex.: Ciências")
ano = c2.selectbox("Ano / série", [""] + [f"{i}º ano" for i in range(1, 10)])
observacoes = st.text_area("Observações (opcional)", placeholder="Ex.: turma com dificuldade de leitura")
info = {"disciplina": disciplina.strip(), "ano": ano, "observacoes": observacoes.strip()}

st.subheader("2. O que você quer gerar?")
modo = st.radio("Tipo de material", ["📝 Formatação de aula", "🧑‍🏫 Material para o quadro", "✅ Criação de prova"],
                horizontal=True, label_visibility="collapsed")

if modo.startswith("📝"):
    duracao = st.selectbox("Duração da aula", ["50 minutos", "45 minutos", "2 aulas de 50 minutos", "1 hora e 30 minutos"])
elif modo.startswith("✅"):
    c1, c2 = st.columns(2)
    quantidade = c1.number_input("Quantidade de questões", 1, 40, 10)
    valor = c2.text_input("Valor total da prova (opcional)", placeholder="Ex.: 10")
    nivel = st.radio("Nível", ["Fácil", "Médio", "Difícil", "Misto (fácil → difícil)"], index=1, horizontal=True)
    nomes_tipos = {"Múltipla escolha": "multipla_escolha", "Verdadeiro ou falso": "verdadeiro_falso",
                   "Dissertativa": "dissertativa", "Completar lacunas": "completar"}
    tipos = st.multiselect("Tipos de questão", list(nomes_tipos), default=["Múltipla escolha", "Dissertativa"])
    c1, c2, c3 = st.columns(3)
    escola = c1.text_input("Escola")
    professor = c2.text_input("Professor(a)")
    turma = c3.text_input("Turma")
    c1, c2 = st.columns(2)
    versoes = c1.selectbox("Versões da prova", [1, 2, 3],
                           format_func=lambda n: {1: "1 versão", 2: "2 versões (A e B)", 3: "3 versões (A, B e C)"}[n])
    gabarito = c2.checkbox("Incluir gabarito no final", value=True)
    st.caption("Versões diferentes mudam a ordem das questões e das alternativas — ajuda a evitar cola.")

# ---------------- gerar ----------------
if st.button("Gerar", type="primary", use_container_width=True):
    if not fotos:
        st.error("Adicione pelo menos uma foto do capítulo.")
        st.stop()
    if modo.startswith("✅") and not tipos:
        st.error("Escolha pelo menos um tipo de questão.")
        st.stop()
    try:
        imagens = [ia.preparar_imagem(f.getvalue()) for f in fotos[:20]]
        with st.spinner("Lendo as páginas e preparando o material… (de 30 segundos a 2 minutos)"):
            if modo.startswith("📝"):
                dados = ia.gerar_plano(imagens, info, duracao)
                arquivo = word.plano_docx(dados)
                st.session_state.resultado = ("plano", dados, arquivo)
            elif modo.startswith("🧑"):
                dados = ia.gerar_quadro(imagens, info)
                arquivo = word.quadro_docx(dados)
                st.session_state.resultado = ("quadro", dados, arquivo)
            else:
                chave_nivel = {"Fácil": "facil", "Médio": "medio", "Difícil": "dificil"}.get(nivel, "misto")
                dados = ia.gerar_prova(imagens, info, int(quantidade), chave_nivel, [nomes_tipos[t] for t in tipos])
                try:
                    valor_total = float(valor.replace(",", ".")) if valor.strip() else 0
                except ValueError:
                    valor_total = 0
                cab = {"escola": escola, "professor": professor, "turma": turma, "disciplina": disciplina}
                arquivo = word.prova_docx(dados, cab, gabarito, versoes, valor_total)
                st.session_state.resultado = ("prova", dados, arquivo)
    except ia.ErroIA as e:
        st.error(str(e))
        st.stop()

# ---------------- resultado ----------------
if "resultado" in st.session_state:
    tipo, dados, arquivo = st.session_state.resultado
    st.divider()
    nome = {"plano": "Plano de aula", "quadro": "Quadro", "prova": "Prova"}[tipo]
    titulo = dados.get("titulo") or nome
    st.download_button(f"⬇️ Baixar {nome.lower()} em Word", arquivo, file_name=f"{nome} - {titulo[:60]}.docx",
                       mime=DOCX, type="primary", use_container_width=True)

    st.header(titulo)
    if tipo == "plano":
        st.write(f"**Disciplina:** {dados.get('disciplina')} · **Ano:** {dados.get('ano')} · **Duração:** {dados.get('duracao')}")
        st.write(dados.get("resumo_do_conteudo", ""))
        for rotulo, chave in (("Objetivos", "objetivos"), ("Habilidades da BNCC", "habilidades_bncc"),
                              ("Conteúdos", "conteudos")):
            if dados.get(chave):
                st.subheader(rotulo)
                st.markdown("\n".join(f"- {i}" for i in dados[chave]))
        st.subheader("Desenvolvimento da aula")
        for i, e in enumerate(dados.get("etapas", []), 1):
            st.markdown(f"**{i}. {e.get('nome')}** ({e.get('tempo')})")
            st.write(e.get("descricao", ""))
        if dados.get("recursos"):
            st.subheader("Recursos")
            st.markdown("\n".join(f"- {i}" for i in dados["recursos"]))
        for rotulo, chave in (("Avaliação", "avaliacao"), ("Tarefa de casa", "tarefa_de_casa"),
                              ("Adaptações e inclusão", "adaptacoes_inclusao")):
            if dados.get(chave):
                st.subheader(rotulo)
                st.write(dados[chave])
    elif tipo == "quadro":
        linhas = []
        for b in dados.get("blocos", []):
            linhas.append(f"### {b.get('subtitulo', '')}")
            linhas += [f"{l}  " for l in b.get("linhas", [])]
        if dados.get("atividade_para_copiar"):
            linhas.append("### Atividade")
            linhas += [f"{i}) {a}  " for i, a in enumerate(dados["atividade_para_copiar"], 1)]
        with st.container(border=True):
            st.markdown("\n".join(linhas))
        if dados.get("dica_para_o_professor"):
            st.info(f"**Dica:** {dados['dica_para_o_professor']}")
    else:
        st.write(f"*{dados.get('instrucoes', '')}*")
        for n, q in enumerate(dados.get("questoes", []), 1):
            st.markdown(f"**{n}.** {q.get('enunciado', '')}")
            alts = q.get("alternativas") or []
            if q.get("tipo") == "multipla_escolha":
                st.markdown("  \n".join(f"{LETRAS[i]}) {a}" for i, a in enumerate(alts)))
            elif q.get("tipo") == "verdadeiro_falso":
                st.markdown("  \n".join(f"( ) {a}" for a in alts))
            c = q.get("alternativa_correta", -1)
            letra = f"**{LETRAS[c]})** " if 0 <= c < len(alts) else ""
            st.caption(f"✔ {letra}{q.get('resposta', '')}")
    st.caption("Revise sempre o material antes de usar com a turma — a IA pode errar.")
