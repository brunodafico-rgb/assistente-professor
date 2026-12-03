"""Servidor web do Assistente do Professor."""
import base64
import os
import secrets
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

import ia
import word

app = FastAPI(title="Assistente do Professor")
SENHA = os.environ.get("APP_SENHA", "")


@app.middleware("http")
async def exigir_senha(request: Request, call_next):
    """Se APP_SENHA estiver definida, pede usuário/senha no navegador (qualquer usuário)."""
    if SENHA and request.url.path != "/saude":
        auth = request.headers.get("authorization", "")
        ok = False
        if auth.startswith("Basic "):
            try:
                _, _, senha = base64.b64decode(auth[6:]).decode().partition(":")
                ok = secrets.compare_digest(senha.encode(), SENHA.encode())
            except Exception:
                ok = False
        if not ok:
            return Response("Senha necessária.", status_code=401,
                            headers={"WWW-Authenticate": 'Basic realm="Assistente do Professor"'})
    return await call_next(request)


@app.get("/saude")
async def saude():
    return {"ok": True}
PASTA = Path(__file__).parent
MAX_IMAGENS = 20
MAX_BYTES = 20 * 1024 * 1024
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@app.exception_handler(ia.ErroIA)
async def _erro_ia(_, exc: ia.ErroIA):
    return JSONResponse(status_code=502, content={"detail": str(exc)})


async def _ler_imagens(arquivos: list[UploadFile]) -> list[dict]:
    if not arquivos:
        raise HTTPException(400, "Envie ao menos uma foto do capítulo.")
    if len(arquivos) > MAX_IMAGENS:
        raise HTTPException(400, f"Envie no máximo {MAX_IMAGENS} fotos por vez.")
    blocos = []
    for arq in arquivos:
        dados = await arq.read()
        if len(dados) > MAX_BYTES:
            raise HTTPException(400, f"A foto {arq.filename} é grande demais (máx. 20 MB).")
        try:
            blocos.append(ia.preparar_imagem(dados))
        except ia.ErroIA as e:
            raise HTTPException(400, f"{arq.filename}: {e}")
    return blocos


def _info(disciplina, ano, observacoes):
    return {"disciplina": disciplina.strip(), "ano": ano.strip(), "observacoes": observacoes.strip()}


@app.post("/api/plano")
async def plano(imagens: list[UploadFile] = File(...), disciplina: str = Form(""),
                ano: str = Form(""), observacoes: str = Form(""), duracao: str = Form("50 minutos")):
    blocos = await _ler_imagens(imagens)
    return await _em_thread(ia.gerar_plano, blocos, _info(disciplina, ano, observacoes), duracao)


@app.post("/api/quadro")
async def quadro(imagens: list[UploadFile] = File(...), disciplina: str = Form(""),
                 ano: str = Form(""), observacoes: str = Form("")):
    blocos = await _ler_imagens(imagens)
    return await _em_thread(ia.gerar_quadro, blocos, _info(disciplina, ano, observacoes))


@app.post("/api/prova")
async def prova(imagens: list[UploadFile] = File(...), disciplina: str = Form(""),
                ano: str = Form(""), observacoes: str = Form(""),
                quantidade: int = Form(10), nivel: str = Form("medio"), tipos: str = Form("")):
    if not 1 <= quantidade <= 40:
        raise HTTPException(400, "Escolha entre 1 e 40 questões.")
    if nivel not in ia.NIVEIS:
        raise HTTPException(400, "Nível inválido.")
    blocos = await _ler_imagens(imagens)
    lista_tipos = [t for t in tipos.split(",") if t]
    return await _em_thread(ia.gerar_prova, blocos, _info(disciplina, ano, observacoes),
                            quantidade, nivel, lista_tipos)


@app.post("/api/word/{tipo}")
async def baixar_word(tipo: str, corpo: dict):
    dados = corpo.get("dados") or {}
    if tipo == "prova":
        try:
            valor = float(str(corpo.get("valor_total") or 0).replace(",", "."))
            versoes = int(corpo.get("versoes") or 1)
        except ValueError:
            raise HTTPException(400, "Valor da prova ou número de versões inválido.")
        conteudo = word.prova_docx(dados, corpo.get("cabecalho") or {},
                                   bool(corpo.get("gabarito", True)), versoes, valor)
    elif tipo == "plano":
        conteudo = word.plano_docx(dados)
    elif tipo == "quadro":
        conteudo = word.quadro_docx(dados)
    else:
        raise HTTPException(404, "Tipo desconhecido.")
    return Response(conteudo, media_type=DOCX,
                    headers={"Content-Disposition": f'attachment; filename="{tipo}.docx"'})


async def _em_thread(func, *args):
    from starlette.concurrency import run_in_threadpool
    return await run_in_threadpool(func, *args)


@app.get("/")
async def inicio():
    return FileResponse(PASTA / "static" / "index.html")


app.mount("/static", StaticFiles(directory=PASTA / "static"), name="static")
