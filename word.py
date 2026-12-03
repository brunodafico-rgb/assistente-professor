"""Gera os arquivos Word (.docx) da prova, do plano de aula e do quadro."""
import copy
import io
import random
import string

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.shared import Cm, Pt


def _documento() -> Document:
    doc = Document()
    estilo = doc.styles["Normal"]
    estilo.font.name = "Arial"
    estilo.font.size = Pt(12)
    for s in doc.sections:
        s.top_margin = s.bottom_margin = Cm(2)
        s.left_margin = s.right_margin = Cm(2)
    return doc


def _titulo(doc, texto, tamanho=16):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(texto)
    r.bold = True
    r.font.size = Pt(tamanho)
    return p


def _subtitulo(doc, texto):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    r = p.add_run(texto)
    r.bold = True
    r.font.size = Pt(13)


def _lista(doc, itens):
    for item in itens:
        if item.strip():
            doc.add_paragraph(item, style="List Bullet")


def _salvar(doc) -> bytes:
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _cabecalho_prova(doc, cab: dict):
    tabela = doc.add_table(rows=3, cols=2)
    tabela.style = "Table Grid"
    tabela.alignment = WD_TABLE_ALIGNMENT.CENTER
    campos = [
        (f"Escola: {cab.get('escola', '')}", f"Professor(a): {cab.get('professor', '')}"),
        ("Aluno(a):", f"Turma: {cab.get('turma', '')}"),
        ("Data: ____/____/______", "Nota:"),
    ]
    for linha, (a, b) in zip(tabela.rows, campos):
        linha.cells[0].text = a
        linha.cells[1].text = b
        linha.cells[0].width = Cm(11)
        linha.cells[1].width = Cm(6)
    doc.add_paragraph()


def embaralhar(prova: dict, semente: int) -> dict:
    """Cria outra versão da prova: muda a ordem das questões e das alternativas."""
    rnd = random.Random(semente)
    nova = copy.deepcopy(prova)
    rnd.shuffle(nova["questoes"])
    for q in nova["questoes"]:
        alts = q.get("alternativas") or []
        if q.get("tipo") == "multipla_escolha" and alts:
            ordem = list(range(len(alts)))
            rnd.shuffle(ordem)
            q["alternativas"] = [alts[i] for i in ordem]
            c = q.get("alternativa_correta", -1)
            q["alternativa_correta"] = ordem.index(c) if 0 <= c < len(alts) else -1
    return nova


def _valor(total: float, n: int) -> str:
    v = round(total / n, 2)
    return f"{v:.2f}".rstrip("0").rstrip(".").replace(".", ",")


def _corpo_prova(doc, prova: dict, cab: dict, versao: str, valor_total: float):
    _cabecalho_prova(doc, cab)
    titulo = prova.get("titulo") or "Avaliação"
    if cab.get("disciplina"):
        titulo = f"{titulo} — {cab['disciplina']}"
    if versao:
        titulo = f"{titulo} (Versão {versao})"
    _titulo(doc, titulo)
    if prova.get("instrucoes"):
        p = doc.add_paragraph()
        p.add_run("Instruções: ").bold = True
        p.add_run(prova["instrucoes"]).italic = True

    questoes = prova.get("questoes", [])
    letras = string.ascii_lowercase
    for n, q in enumerate(questoes, start=1):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(12)
        p.paragraph_format.keep_with_next = True
        p.add_run(f"{n}. ").bold = True
        if valor_total:
            p.add_run(f"({_valor(valor_total, len(questoes))} pt) ").italic = True
        p.add_run(q.get("enunciado", ""))
        tipo = q.get("tipo")
        alternativas = q.get("alternativas") or []
        if tipo == "multipla_escolha":
            for i, alt in enumerate(alternativas):
                a = doc.add_paragraph(f"{letras[i]}) {alt}")
                a.paragraph_format.left_indent = Cm(0.8)
        elif tipo == "verdadeiro_falso":
            for alt in alternativas:
                a = doc.add_paragraph(f"(   ) {alt}")
                a.paragraph_format.left_indent = Cm(0.8)
        elif tipo == "dissertativa":
            for _ in range(4):
                doc.add_paragraph("_" * 78)
        elif alternativas:  # completar com banco de palavras, se houver
            doc.add_paragraph("Palavras: " + " / ".join(alternativas))


def _gabarito(doc, prova: dict, versao: str):
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
    _titulo(doc, f"GABARITO{' — Versão ' + versao if versao else ''} (uso do professor)", 14)
    for n, q in enumerate(prova.get("questoes", []), start=1):
        p = doc.add_paragraph()
        p.add_run(f"{n}. ").bold = True
        c = q.get("alternativa_correta", -1)
        alts = q.get("alternativas") or []
        if q.get("tipo") == "multipla_escolha" and 0 <= c < len(alts):
            p.add_run(f"{string.ascii_lowercase[c]}) {alts[c]}").bold = True
            if q.get("resposta"):
                p.add_run(f" — {q['resposta']}")
        else:
            p.add_run(q.get("resposta", ""))
        if q.get("habilidade"):
            h = doc.add_paragraph()
            h.paragraph_format.left_indent = Cm(0.8)
            r = h.add_run(f"Avalia: {q['habilidade']}")
            r.italic = True
            r.font.size = Pt(10)


def prova_docx(prova: dict, cab: dict, incluir_gabarito: bool = True,
               versoes: int = 1, valor_total: float = 0) -> bytes:
    doc = _documento()
    versoes = max(1, min(int(versoes or 1), 4))
    for i in range(versoes):
        rotulo = string.ascii_uppercase[i] if versoes > 1 else ""
        p = prova if i == 0 else embaralhar(prova, semente=i)
        if i > 0:
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        _corpo_prova(doc, p, cab, rotulo, valor_total)
        if incluir_gabarito:
            _gabarito(doc, p, rotulo)
    return _salvar(doc)


def plano_docx(plano: dict) -> bytes:
    doc = _documento()
    _titulo(doc, "PLANO DE AULA")
    _titulo(doc, plano.get("titulo", ""), 14)
    info = doc.add_paragraph()
    for rotulo, chave in (("Disciplina", "disciplina"), ("Ano", "ano"), ("Duração", "duracao")):
        if plano.get(chave):
            info.add_run(f"{rotulo}: ").bold = True
            info.add_run(f"{plano[chave]}    ")
    if plano.get("resumo_do_conteudo"):
        _subtitulo(doc, "Resumo do conteúdo")
        doc.add_paragraph(plano["resumo_do_conteudo"])
    for rotulo, chave in (("Objetivos", "objetivos"), ("Habilidades da BNCC", "habilidades_bncc"),
                          ("Conteúdos", "conteudos")):
        if plano.get(chave):
            _subtitulo(doc, rotulo)
            _lista(doc, plano[chave])
    if plano.get("etapas"):
        _subtitulo(doc, "Desenvolvimento da aula")
        for i, e in enumerate(plano["etapas"], start=1):
            p = doc.add_paragraph()
            p.add_run(f"{i}. {e.get('nome', '')}").bold = True
            if e.get("tempo"):
                p.add_run(f" ({e['tempo']})")
            doc.add_paragraph(e.get("descricao", ""))
    if plano.get("recursos"):
        _subtitulo(doc, "Recursos")
        _lista(doc, plano["recursos"])
    for rotulo, chave in (("Avaliação", "avaliacao"), ("Tarefa de casa", "tarefa_de_casa"),
                          ("Adaptações e inclusão", "adaptacoes_inclusao")):
        if plano.get(chave):
            _subtitulo(doc, rotulo)
            doc.add_paragraph(plano[chave])
    return _salvar(doc)


def quadro_docx(quadro: dict) -> bytes:
    doc = _documento()
    _titulo(doc, quadro.get("titulo", "Quadro"))
    for b in quadro.get("blocos", []):
        if b.get("subtitulo"):
            _subtitulo(doc, b["subtitulo"])
        for linha in b.get("linhas", []):
            doc.add_paragraph(linha)
    if quadro.get("atividade_para_copiar"):
        _subtitulo(doc, "Atividade")
        for i, a in enumerate(quadro["atividade_para_copiar"], start=1):
            doc.add_paragraph(f"{i}) {a}")
    if quadro.get("dica_para_o_professor"):
        _subtitulo(doc, "Dica para o professor")
        doc.add_paragraph(quadro["dica_para_o_professor"]).runs[0].italic = True
    return _salvar(doc)
