"""Chamadas ao Claude: lê as fotos do livro e gera plano de aula, quadro ou prova."""
import base64
import io
import json

import anthropic
from PIL import Image, ImageOps

MODELO = "claude-opus-5-5"
client = anthropic.Anthropic()  # usa ANTHROPIC_API_KEY (ou `ant auth login`)

LADO_MAXIMO = 1800  # px — fotos de celular são reduzidas antes do envio

SISTEMA = (
    "Você é um assistente pedagógico experiente que ajuda professores do Ensino "
    "Fundamental no Brasil. Você recebe fotos de páginas de capítulos de livros "
    "didáticos e produz materiais de aula em português do Brasil, com linguagem "
    "adequada à faixa etária indicada. Baseie-se SOMENTE no conteúdo das imagens; "
    "se alguma parte estiver ilegível, ignore-a em vez de inventar. Quando citar "
    "habilidades da BNCC, use apenas códigos dos quais tenha certeza."
)


class ErroIA(Exception):
    pass


def preparar_imagem(dados: bytes) -> dict:
    """Corrige rotação, reduz e converte para JPEG; devolve o bloco de imagem da API."""
    try:
        img = Image.open(io.BytesIO(dados))
        img = ImageOps.exif_transpose(img)
    except Exception as e:  # arquivo que não é imagem
        raise ErroIA("Um dos arquivos enviados não é uma imagem válida.") from e
    img = img.convert("RGB")
    img.thumbnail((LADO_MAXIMO, LADO_MAXIMO))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return {
        "type": "image",
        "source": {
            "type": "base64",
            "media_type": "image/jpeg",
            "data": base64.standard_b64encode(buf.getvalue()).decode("ascii"),
        },
    }


def _contexto(info: dict) -> str:
    partes = []
    if info.get("disciplina"):
        partes.append(f"Disciplina: {info['disciplina']}")
    if info.get("ano"):
        partes.append(f"Ano/série: {info['ano']}")
    if info.get("observacoes"):
        partes.append(f"Observações do professor: {info['observacoes']}")
    return "\n".join(partes) or "Disciplina e ano não informados: deduza pelo conteúdo."


def _chamar(imagens: list[dict], pedido: str, schema: dict, esforco: str) -> dict:
    conteudo = [*imagens, {"type": "text", "text": pedido}]
    try:
        with client.beta.messages.stream(
            model=MODELO,
            max_tokens=32000,
            system=SISTEMA,
            output_config={
                "effort": esforco,
                "format": {"type": "json_schema", "schema": schema},
            },
            # Se o modelo recusar por engano, a API tenta de novo em outro modelo.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": conteudo}],
        ) as stream:
            resposta = stream.get_final_message()
    except anthropic.AuthenticationError as e:
        raise ErroIA("Chave da API inválida. Verifique ANTHROPIC_API_KEY.") from e
    except anthropic.RateLimitError as e:
        raise ErroIA("Muitas solicitações ao mesmo tempo. Tente de novo em instantes.") from e
    except anthropic.BadRequestError as e:
        raise ErroIA(f"Solicitação recusada pela API: {e.message}") from e
    except anthropic.APIStatusError as e:
        raise ErroIA(f"Erro no serviço de IA ({e.status_code}). Tente novamente.") from e
    except anthropic.APIConnectionError as e:
        raise ErroIA("Sem conexão com o serviço de IA.") from e

    if resposta.stop_reason == "refusal":
        raise ErroIA("A IA não conseguiu processar estas imagens. Tente outras fotos.")
    if resposta.stop_reason == "max_tokens":
        raise ErroIA("O material ficou grande demais. Tente com menos páginas ou questões.")
    texto = next((b.text for b in resposta.content if b.type == "text"), None)
    if not texto:
        raise ErroIA("A IA não devolveu conteúdo. Tente novamente.")
    return json.loads(texto)


def _obj(props: dict) -> dict:
    return {
        "type": "object",
        "properties": props,
        "required": list(props),
        "additionalProperties": False,
    }


TXT = {"type": "string"}
LISTA = {"type": "array", "items": TXT}

SCHEMA_PLANO = _obj({
    "titulo": TXT,
    "disciplina": TXT,
    "ano": TXT,
    "duracao": TXT,
    "resumo_do_conteudo": TXT,
    "objetivos": LISTA,
    "habilidades_bncc": LISTA,
    "conteudos": LISTA,
    "etapas": {"type": "array", "items": _obj({
        "nome": TXT, "tempo": TXT, "descricao": TXT,
    })},
    "recursos": LISTA,
    "avaliacao": TXT,
    "tarefa_de_casa": TXT,
    "adaptacoes_inclusao": TXT,
})

SCHEMA_QUADRO = _obj({
    "titulo": TXT,
    "blocos": {"type": "array", "items": _obj({"subtitulo": TXT, "linhas": LISTA})},
    "atividade_para_copiar": LISTA,
    "dica_para_o_professor": TXT,
})

TIPOS_QUESTAO = ["multipla_escolha", "verdadeiro_falso", "dissertativa", "completar"]

SCHEMA_PROVA = _obj({
    "titulo": TXT,
    "instrucoes": TXT,
    "questoes": {"type": "array", "items": _obj({
        "tipo": {"type": "string", "enum": TIPOS_QUESTAO},
        "enunciado": TXT,
        "alternativas": LISTA,
        "alternativa_correta": {"type": "integer"},
        "resposta": TXT,
        "habilidade": TXT,
    })},
})


def gerar_plano(imagens, info, duracao: str) -> dict:
    pedido = f"""{_contexto(info)}
Duração da aula: {duracao or "50 minutos"}

Crie um PLANO DE AULA completo para ensinar o conteúdo destas páginas.
- Divida a aula em etapas (acolhida/aquecimento, desenvolvimento, prática, fechamento) com tempo de cada uma somando a duração.
- Na descrição de cada etapa diga concretamente o que o professor fala, pergunta e faz.
- Sugira atividades práticas e perguntas para checar a compreensão.
- Em adaptações, dê sugestões para alunos com dificuldade ou deficiência.
- Se não tiver certeza de um código BNCC, deixe a lista vazia."""
    return _chamar(imagens, pedido, SCHEMA_PLANO, "medium")


def gerar_quadro(imagens, info) -> dict:
    pedido = f"""{_contexto(info)}

Crie o MATERIAL PARA ESCREVER NO QUADRO (lousa) sobre o conteúdo destas páginas.
- Texto curto e objetivo, no formato que os alunos vão copiar no caderno.
- Use tópicos, definições curtas, exemplos e, quando couber, esquemas simples em texto.
- Cada item de "linhas" é uma linha do quadro. Não use markdown.
- Em "atividade_para_copiar", coloque de 3 a 5 exercícios curtos para os alunos responderem no caderno."""
    return _chamar(imagens, pedido, SCHEMA_QUADRO, "medium")


NIVEIS = {
    "facil": "FÁCIL: perguntas diretas, de reconhecimento e memorização, vocabulário simples.",
    "medio": "MÉDIO: exige compreensão e aplicação do conteúdo, algumas questões de interpretação.",
    "dificil": "DIFÍCIL: exige análise, relação entre ideias, situações-problema e justificativas.",
    "misto": "MISTO: comece com questões fáceis, depois médias e termine com difíceis "
             "(aprox. 40% fácil, 40% médio, 20% difícil).",
}
NOMES_TIPOS = {
    "multipla_escolha": "múltipla escolha (4 alternativas, só uma correta)",
    "verdadeiro_falso": "verdadeiro ou falso (alternativas = afirmações; resposta = V ou F de cada uma, na ordem)",
    "dissertativa": "dissertativa (alternativas vazia; resposta = resposta esperada)",
    "completar": "completar lacunas (use ______ no enunciado; alternativas vazia)",
}


def gerar_prova(imagens, info, quantidade: int, nivel: str, tipos: list[str]) -> dict:
    tipos = [t for t in tipos if t in NOMES_TIPOS] or ["multipla_escolha", "dissertativa"]
    pedido = f"""{_contexto(info)}

Crie uma PROVA sobre o conteúdo destas páginas.
- Exatamente {quantidade} questões.
- Nível: {NIVEIS.get(nivel, NIVEIS["medio"])}
- Tipos permitidos (distribua entre eles): {"; ".join(NOMES_TIPOS[t] for t in tipos)}.
- Nas alternativas, NÃO escreva as letras (a, b, c...) — elas serão adicionadas depois.
- Em múltipla escolha, "alternativa_correta" é a posição da alternativa certa contando a partir de 0 (0 = primeira). Nos outros tipos use -1.
- Na resposta de múltipla escolha, explique em uma frase por que a alternativa está certa (sem citar letra).
- Nas dissertativas, a resposta deve trazer a resposta esperada e um critério de correção curto (o que vale nota total e parcial).
- Em "habilidade", escreva em poucas palavras o que a questão avalia; inclua o código BNCC só se tiver certeza.
- Varie a posição da alternativa correta.
- Não numere os enunciados. Use linguagem clara para a idade dos alunos.
- "instrucoes" são as orientações gerais para o aluno no topo da prova."""
    esforco = "high" if quantidade > 15 or nivel == "dificil" else "medium"
    prova = _chamar(imagens, pedido, SCHEMA_PROVA, esforco)
    prova["questoes"] = prova["questoes"][:quantidade]
    for q in prova["questoes"]:
        n = len(q.get("alternativas") or [])
        if q["tipo"] != "multipla_escolha" or not 0 <= q.get("alternativa_correta", -1) < n:
            q["alternativa_correta"] = -1
    return prova
