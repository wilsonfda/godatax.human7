# -*- coding: utf-8 -*-
"""
Regenerates the New-Instrument-Onboarding process diagram, including the
GDX_SKILL_GENERATE_GOOGLE_FORM / GDX_SKILL_LOAD_GOOGLE_FORM_ANSWERS branch
(an alternative to the .xlsx export/load pair -- never both for the same
instrument rollout) and GDX_SKILL_DELETE_STUDY as a separate escape hatch.

Usage:
    python generate_process_diagram.py en   -> writes process_en.png
    python generate_process_diagram.py pt   -> writes process_pt.png
    python generate_process_diagram.py      -> writes both
"""
import sys
import textwrap
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch

CANVAS_W = 166
FULL_X0, FULL_X1 = 6, 160
COL_GAP = 6
COL_W = (FULL_X1 - FULL_X0 - COL_GAP) / 2
COLA_X0 = FULL_X0
COLA_X1 = COLA_X0 + COL_W
COLB_X0 = COLA_X1 + COL_GAP
COLB_X1 = FULL_X1

# The figure width is fixed at CANVAS_W data-units == 16.6 inches, i.e. 10
# data-units per inch == 7.2 points per data-unit. The figure HEIGHT is sized
# to the content automatically (see build()), using this exact same
# units-per-inch so 1 unit means the same physical size on both axes --
# otherwise circles render as ellipses and line-height constants tuned "by
# eye" in one axis silently blow up on the other.
UNITS_PER_INCH = 10.0
PT_PER_UNIT = 72.0 / UNITS_PER_INCH  # 7.2


def pt(points):
    return points / PT_PER_UNIT


LINE_H = pt(12.5)
HEADER_H = pt(24)
PAD_TOP = pt(7)
PAD_BOT = pt(9)
ARROW_GAP = pt(15)
FILE_LINE_H = pt(12.5)
HEADER_Y_OFF = pt(11)
BULLETS_GAP = pt(15)
NUM_RADIUS = pt(9.5)

FULL_CHARS = 150
COL_CHARS = 62

TXT = {
    "en": dict(
        title="New Study / Instrument — Creation, Export & Load Flow",
        subtitle=(
            "From conversational intake to loading real participant answers for scoring and analysis — "
            "pick ONE collection path per instrument rollout: spreadsheet (.xlsx) OR Google Forms, never both"
        ),
        actor="A person describes a new study/instrument to Claude",
        b1_title="GDX_SKILL_NEW_STUDY",
        b1_tag="conversational — asks questions, never writes to the database",
        b1_bul=[
            "reads the schema + the live catalog (check_catalog.js)",
            "interviews the user, table by table (study → instrument → phenomenon → construct → "
            "variable/indicator → response anchors → items)",
            "writes + validates an intake JSON (validate_intake.py)",
        ],
        f1="new_study_intake/<slug>/intake.json",
        f1_tag="the contract every skill below reads",
        b2_title="GDX_SKILL_RECORD_NEW_STUDY",
        b2_tag="generator + writer to the database",
        b2_bul=[
            "re-validates intake.json before generating anything",
            "generates 01_new_study.sql + 02_new_instrument_NN_*.sql (one EXECUTE BLOCK, "
            "trigger-assigned ids — never hardcoded)",
            "runs them against Firebird — dry-run first, then real",
        ],
        f2="rows in GDX_PSY_STUDY / PHENOMENON / CONSTRUCT / VARIABLE / INDICATOR / INSTRUMENT / "
           "INSTRUMENT_ITEM / ITEM_ALTERNATIVE / INDICATOR_ITEM, ready to collect answers against",
        branch="CHOOSE ONE PATH TO COLLECT ANSWERS — never both for the same instrument rollout",
        colA_hdr="PATH A — Spreadsheet (.xlsx)",
        colB_hdr="PATH B — Google Forms (new)",
        b3a_title="GDX_SKILL_EXPORT_NEW_STUDY",
        b3a_tag="reads Firebird, writes a blank questionnaire",
        b3a_bul=[
            "reads that study's instruments/items/alternatives (resolved by NAME+VERSION from intake.json)",
            "writes a “Participant” sheet + one sheet per instrument, with a dropdown Answer column",
            "writes a hidden META sheet with every id resolved at export time",
        ],
        f3a="GDX_SKILL_EXPORT_NEW_STUDY_<Title>__<slug>.xlsx",
        f3a_tag="duplicate once per participant, send it out",
        b4a_title="GDX_SKILL_LOAD_NEW_STUDY_ANSWERS",
        b4a_tag="reads ONE filled .xlsx, writes to Firebird",
        b4a_bul=[
            "trusts the file's own META sheet for every id — never re-resolves names against the database",
            "creates/reuses GDX_PSY_PERSON + GDX_PSY_STUDY_PARTICIPANT",
            "inserts GDX_PSY_APPLICATION + GDX_PSY_ITEM_RESPONSE rows",
            "then GDX_PSY_VARIABLE_RESULT — ONLY for a confirmed formula (SCORE_FORMULAS, §6.3)",
        ],
        b3b_title="GDX_SKILL_GENERATE_GOOGLE_FORM",
        b3b_tag="reads Firebird, creates a real Google Form",
        b3b_bul=[
            "resolves STUDY/INSTRUMENT by (NAME, VERSION) from intake.json, reads items + alternatives",
            "builds the Form via the Forms API: a Participant-Info section + one section per instrument + "
            "one RADIO/text question per item, in ITEM_ORDER",
            "captures every questionId the instant it is created — the key that replaces the META sheet",
        ],
        f3b="google_form_map.json (formId + 3 id maps)",
        f3b_tag="plays the META sheet's role — send the responder link to participants",
        b4b_title="GDX_SKILL_LOAD_GOOGLE_FORM_ANSWERS",
        b4b_tag="reads Form responses via the API, writes to Firebird",
        b4b_bul=[
            "reads google_form_map.json; calls forms.responses.list for that formId",
            "resolves each item by questionId — no text matching needed for that step",
            "a chosen option's text is matched only within that one question's own small alternative set",
            "writes the same PERSON→PARTICIPANT→APPLICATION→ITEM_RESPONSE chain, "
            "idempotent per (formId, responseId)",
        ],
        f4="rows in GDX_PSY_ITEM_RESPONSE (always), plus GDX_PSY_VARIABLE_RESULT (only where a confirmed "
           "formula exists) — one participant's real answers, from EITHER path, ready for further "
           "scoring/analysis",
        del_title="GDX_SKILL_DELETE_STUDY — escape hatch (independent of the flow above)",
        del_tag="always run --dry-run first",
        del_bul=[
            "permanently deletes ONE study and everything exclusively tied to it: participants, applications, "
            "responses, results, cardiac-coherence sessions, the matching DW rows, Neo4j nodes/relationships, "
            "and that study's dashboard files",
            "NEVER deletes shared catalog data (instruments, items, constructs, phenomena) — that stays as "
            "reusable knowledge base for future studies, even if only this one study used it",
        ],
        del_arrow="reverses steps 2–4 above, for one study, on explicit request",
    ),
    "pt": dict(
        title="Novo Estudo / Instrumento — Fluxo de Criação, Exportação e Carga",
        subtitle=(
            "Do intake conversacional ao carregamento de respostas reais para pontuação e análise — "
            "escolha UM método de coleta por instrumento: planilha (.xlsx) OU Google Forms, nunca os dois"
        ),
        actor="Uma pessoa descreve um novo estudo/instrumento ao Claude",
        b1_title="GDX_SKILL_NEW_STUDY",
        b1_tag="conversacional — faz perguntas, não escreve no banco",
        b1_bul=[
            "lê o esquema + o catálogo vivo (check_catalog.js)",
            "entrevista o usuário, tabela por tabela (estudo → instrumento → fenômeno → "
            "constructo → variável/indicador → âncoras de resposta → itens)",
            "escreve + valida um JSON de intake (validate_intake.py)",
        ],
        f1="new_study_intake/<slug>/intake.json",
        f1_tag="o contrato que toda skill abaixo lê",
        b2_title="GDX_SKILL_RECORD_NEW_STUDY",
        b2_tag="gerador + gravador no banco",
        b2_bul=[
            "revalida o intake.json antes de gerar qualquer coisa",
            "gera 01_new_study.sql + 02_new_instrument_NN_*.sql (um EXECUTE BLOCK, "
            "ids atribuídos por trigger — nunca fixos no código)",
            "executa contra o Firebird — dry-run primeiro, depois real",
        ],
        f2="linhas de GDX_PSY_STUDY / PHENOMENON / CONSTRUCT / VARIABLE / INDICATOR / INSTRUMENT / "
           "INSTRUMENT_ITEM / ITEM_ALTERNATIVE / INDICATOR_ITEM, prontas para coletar respostas",
        branch="ESCOLHA UM CAMINHO PARA COLETAR RESPOSTAS — nunca os dois para o mesmo instrumento",
        colA_hdr="CAMINHO A — Planilha (.xlsx)",
        colB_hdr="CAMINHO B — Google Forms (novo)",
        b3a_title="GDX_SKILL_EXPORT_NEW_STUDY",
        b3a_tag="lê o Firebird, escreve um questionário em branco",
        b3a_bul=[
            "lê os instrumentos/itens/alternativas daquele estudo (resolvidos por NOME+VERSÃO do intake.json)",
            "escreve uma aba “Participante” + uma aba por instrumento, com coluna de Resposta em dropdown",
            "escreve uma aba oculta META com todos os ids resolvidos no momento da exportação",
        ],
        f3a="GDX_SKILL_EXPORT_NEW_STUDY_<Título>__<slug>.xlsx",
        f3a_tag="duplique uma cópia por participante e envie",
        b4a_title="GDX_SKILL_LOAD_NEW_STUDY_ANSWERS",
        b4a_tag="lê UM .xlsx preenchido, escreve no Firebird",
        b4a_bul=[
            "confia na própria aba META do arquivo para os ids — nunca torna a resolver nomes contra o banco",
            "cria/reutiliza GDX_PSY_PERSON + GDX_PSY_STUDY_PARTICIPANT",
            "insere GDX_PSY_APPLICATION + linhas de GDX_PSY_ITEM_RESPONSE",
            "então GDX_PSY_VARIABLE_RESULT — APENAS para uma fórmula confirmada (SCORE_FORMULAS, §6.3)",
        ],
        b3b_title="GDX_SKILL_GENERATE_GOOGLE_FORM",
        b3b_tag="lê o Firebird, cria um Google Form real",
        b3b_bul=[
            "resolve ESTUDO/INSTRUMENTO por (NOME, VERSÃO) do intake.json, lê itens + alternativas",
            "monta o Form via Forms API: uma seção de Dados do Participante + uma seção por instrumento + "
            "uma pergunta RADIO/texto por item, em ordem",
            "captura o questionId de cada pergunta no instante em que é criada — a chave que substitui a aba META",
        ],
        f3b="google_form_map.json (formId + 3 mapas de ids)",
        f3b_tag="faz o papel da aba META — envie o link do formulário aos participantes",
        b4b_title="GDX_SKILL_LOAD_GOOGLE_FORM_ANSWERS",
        b4b_tag="lê as respostas do Form via API, escreve no Firebird",
        b4b_bul=[
            "lê google_form_map.json; chama forms.responses.list para aquele formId",
            "resolve cada item pelo questionId — nenhuma comparação de texto necessária nessa etapa",
            "o texto de uma opção escolhida só é comparado dentro do pequeno conjunto daquela pergunta",
            "escreve a mesma cadeia PESSOA→PARTICIPANTE→APLICAÇÃO→RESPOSTA, "
            "idempotente por (formId, responseId)",
        ],
        f4="linhas de GDX_PSY_ITEM_RESPONSE (sempre), mais GDX_PSY_VARIABLE_RESULT (apenas onde existe uma "
           "fórmula confirmada) — as respostas reais de um participante, vindas de QUALQUER UM dos dois "
           "caminhos, prontas para pontuação/análise adicional",
        del_title="GDX_SKILL_DELETE_STUDY — válvula de escape (independente do fluxo acima)",
        del_tag="sempre rode --dry-run primeiro",
        del_bul=[
            "apaga permanentemente UM estudo e tudo exclusivamente ligado a ele: participantes, aplicações, "
            "respostas, resultados, sessões de coerência cardíaca, as linhas correspondentes do DW, "
            "nós/relações do Neo4j, e os arquivos de dashboard daquele estudo",
            "NUNCA apaga dados de catálogo compartilhados (instrumentos, itens, constructos, fenômenos) — "
            "eles continuam como base de conhecimento reutilizável para estudos futuros",
        ],
        del_arrow="reverte os passos 2–4 acima, para um único estudo, sob pedido explícito",
    ),
}


def wrap_bullet(text, width):
    return textwrap.wrap(text, width=width, break_long_words=False)


class Drawer:
    def __init__(self):
        self.y = 0.0
        self.fig = plt.figure(figsize=(16.6, 10))
        self.ax = self.fig.add_axes([0, 0, 1, 1])
        self.ax.set_xlim(0, CANVAS_W)
        self.ax.axis("off")

    def advance(self, dy):
        self.y += dy

    def draw_title(self, title, subtitle):
        self.advance(pt(14))
        self.ax.text(CANVAS_W / 2, self.y, title, ha="center", va="top",
                     fontsize=21, fontweight="bold")
        self.advance(pt(30))
        self.ax.text(CANVAS_W / 2, self.y, subtitle, ha="center", va="top",
                     fontsize=10.8, style="italic", color="#333333", wrap=True)
        self.advance(pt(26))

    def draw_arrow(self, x, gap=ARROW_GAP):
        y0, y1 = self.y, self.y + gap
        self.ax.add_patch(FancyArrowPatch((x, y0), (x, y1), arrowstyle="-|>",
                                           mutation_scale=16, linewidth=1.6, color="black"))
        self.advance(gap)

    def draw_actor(self, text):
        h = pt(34)
        self.ax.add_patch(FancyBboxPatch((FULL_X0 + 25, self.y), FULL_X1 - FULL_X0 - 50, h,
                                          boxstyle=f"round,pad=0,rounding_size={pt(6):.3f}",
                                          linewidth=1.4, edgecolor="black", facecolor="white"))
        self.ax.text(CANVAS_W / 2, self.y + h / 2, text, ha="center", va="center", fontsize=12)
        self.advance(h)
        self.draw_arrow(CANVAS_W / 2)

    def draw_process_box(self, x0, x1, number, title, tag, bullets, char_width, dashed=False, narrow=False):
        wrapped = []
        for b in bullets:
            wl = wrap_bullet(b, char_width)
            wrapped.append(wl)
        n_lines = sum(len(wl) for wl in wrapped)
        extra_h = pt(13) if narrow else 0  # room for the tag on its own line
        h = HEADER_H + extra_h + PAD_TOP + n_lines * LINE_H + PAD_BOT
        w = x1 - x0
        self.ax.add_patch(FancyBboxPatch(
            (x0, self.y), w, h, boxstyle=f"round,pad=0,rounding_size={pt(7):.3f}",
            linewidth=1.8, edgecolor="black", facecolor="white",
            linestyle=(0, (5, 3)) if dashed else "solid"))
        header_y = self.y + PAD_TOP + HEADER_Y_OFF
        tx = x0 + 6.5
        if number is not None:
            self.ax.add_patch(plt.Circle((x0 + 5, header_y), NUM_RADIUS, color="#D9D9D9", zorder=3))
            self.ax.text(x0 + 5, header_y, str(number), ha="center", va="center",
                         fontsize=11, fontweight="bold", zorder=4)
            tx = x0 + 10.5
        self.ax.text(tx, header_y, title, ha="left", va="center", fontsize=12 if narrow else 13,
                     fontweight="bold", family="monospace")
        if narrow:
            self.ax.text(tx, header_y + pt(13), tag, ha="left", va="center", fontsize=8.2,
                         style="italic", color="#555555")
            by = header_y + pt(13) + BULLETS_GAP
        else:
            self.ax.text(x1 - 3, header_y, tag, ha="right", va="center", fontsize=8.4,
                         style="italic", color="#555555")
            by = header_y + BULLETS_GAP
        li = 0
        for wl in wrapped:
            for j, line in enumerate(wl):
                prefix = "•  " if j == 0 else "   "
                self.ax.text(tx - 3.0, by + li * LINE_H, prefix + line, ha="left", va="top",
                             fontsize=9.4)
                li += 1
        self.advance(h)

    def draw_file_box(self, x0, x1, text, char_width, tag=None, mono=True, small_tag_below=False):
        lines = wrap_bullet(text, char_width) if isinstance(text, str) else text
        n = len(lines)
        pad = pt(9)
        h = n * FILE_LINE_H + pad
        w = x1 - x0
        self.ax.add_patch(FancyBboxPatch((x0, self.y), w, h,
                                          boxstyle=f"round,pad=0,rounding_size={pt(4):.3f}",
                                          linewidth=1.2, edgecolor="#AAAAAA", facecolor="#F0F0F0"))
        top_pad = pad * 0.55
        for i, line in enumerate(lines):
            self.ax.text((x0 + x1) / 2 if small_tag_below else x0 + 3.5, self.y + top_pad + i * FILE_LINE_H,
                         line, ha="center" if small_tag_below else "left", va="top",
                         fontsize=9.4, family="monospace" if mono else "sans-serif")
        if tag and not small_tag_below:
            self.ax.text(x1 + 2.0, self.y + h / 2, tag, ha="left", va="center",
                         fontsize=8.4, style="italic", color="#555555")
        self.advance(h)
        if tag and small_tag_below:
            self.advance(pt(4))
            tag_lines = wrap_bullet(tag, int(char_width * 1.15))
            for tl in tag_lines:
                self.ax.text((x0 + x1) / 2, self.y, tl, ha="center", va="top",
                             fontsize=8.2, style="italic", color="#555555")
                self.advance(pt(11))

    def draw_branch_label(self, text):
        h = pt(32)
        self.ax.add_patch(FancyBboxPatch((FULL_X0 + 8, self.y), (FULL_X1 - FULL_X0) - 16, h,
                                          boxstyle=f"round,pad=0,rounding_size={pt(9):.3f}",
                                          linewidth=1.8, edgecolor="black", facecolor="#2B2B2B"))
        self.ax.text(CANVAS_W / 2, self.y + h / 2, text, ha="center", va="center",
                     fontsize=11, fontweight="bold", color="white")
        self.advance(h)

    def draw_col_header(self, x0, x1, text):
        h = pt(27)
        self.ax.add_patch(FancyBboxPatch((x0, self.y), x1 - x0, h,
                                          boxstyle=f"round,pad=0,rounding_size={pt(5):.3f}",
                                          linewidth=1.3, edgecolor="black", facecolor="#E8E8E8"))
        self.ax.text((x0 + x1) / 2, self.y + h / 2, text, ha="center", va="center",
                     fontsize=11.5, fontweight="bold")
        return h


def build(lang, outfile):
    t = TXT[lang]
    d = Drawer()

    d.draw_title(t["title"], t["subtitle"])
    d.draw_actor(t["actor"])

    d.draw_process_box(FULL_X0, FULL_X1, 1, t["b1_title"], t["b1_tag"], t["b1_bul"], FULL_CHARS)
    d.draw_arrow(CANVAS_W / 2)
    d.draw_file_box(FULL_X0 + 15, FULL_X1 - 15, t["f1"], FULL_CHARS - 20, tag=t["f1_tag"], small_tag_below=True)
    d.draw_arrow(CANVAS_W / 2)

    d.draw_process_box(FULL_X0, FULL_X1, 2, t["b2_title"], t["b2_tag"], t["b2_bul"], FULL_CHARS)
    d.draw_arrow(CANVAS_W / 2)
    d.draw_file_box(FULL_X0 + 6, FULL_X1 - 6, t["f2"], FULL_CHARS - 4, mono=True)
    d.draw_arrow(CANVAS_W / 2)

    d.draw_branch_label(t["branch"])
    branch_bottom = d.y
    colA_cx = (COLA_X0 + COLA_X1) / 2
    colB_cx = (COLB_X0 + COLB_X1) / 2
    for cx in (colA_cx, colB_cx):
        d.ax.add_patch(FancyArrowPatch((cx, branch_bottom), (cx, branch_bottom + ARROW_GAP),
                                        arrowstyle="-|>", mutation_scale=15, linewidth=1.5, color="black"))
    d.advance(ARROW_GAP)

    col_top = d.y
    hh = d.draw_col_header(COLA_X0, COLA_X1, t["colA_hdr"])
    d.y = col_top
    d.draw_col_header(COLB_X0, COLB_X1, t["colB_hdr"])
    d.y = col_top + hh + pt(10)

    boxes_top = d.y

    # --- Column A ---
    d.y = boxes_top
    d.draw_process_box(COLA_X0, COLA_X1, 3, t["b3a_title"], t["b3a_tag"], t["b3a_bul"], COL_CHARS, narrow=True)
    d.draw_arrow(colA_cx)
    d.draw_file_box(COLA_X0 + 2, COLA_X1 - 2, t["f3a"], COL_CHARS, tag=t["f3a_tag"], small_tag_below=True)
    d.draw_arrow(colA_cx)
    d.draw_process_box(COLA_X0, COLA_X1, 4, t["b4a_title"], t["b4a_tag"], t["b4a_bul"], COL_CHARS, narrow=True)
    a_bottom = d.y

    # --- Column B ---
    d.y = boxes_top
    d.draw_process_box(COLB_X0, COLB_X1, 3, t["b3b_title"], t["b3b_tag"], t["b3b_bul"], COL_CHARS, narrow=True)
    d.draw_arrow(colB_cx)
    d.draw_file_box(COLB_X0 + 2, COLB_X1 - 2, t["f3b"], COL_CHARS, tag=t["f3b_tag"], small_tag_below=True)
    d.draw_arrow(colB_cx)
    d.draw_process_box(COLB_X0, COLB_X1, 4, t["b4b_title"], t["b4b_tag"], t["b4b_bul"], COL_CHARS, narrow=True)
    b_bottom = d.y

    d.y = max(a_bottom, b_bottom)
    merge_y = d.y
    for cx in (colA_cx, colB_cx):
        d.ax.add_patch(FancyArrowPatch((cx, merge_y), (CANVAS_W / 2, merge_y + ARROW_GAP),
                                        arrowstyle="-|>", mutation_scale=15, linewidth=1.5, color="black"))
    d.advance(ARROW_GAP)

    d.draw_file_box(FULL_X0 + 4, FULL_X1 - 4, t["f4"], FULL_CHARS - 6, mono=False)

    d.advance(pt(34))
    sep_y = d.y
    d.ax.plot([FULL_X0, FULL_X1], [sep_y, sep_y], color="#BBBBBB", linewidth=1.0, linestyle=(0, (2, 3)))
    d.advance(pt(20))

    del_top = d.y
    d.ax.text(FULL_X0 + 2, del_top - pt(8), "⚠ " + t["del_arrow"], ha="left", va="bottom",
              fontsize=8.6, style="italic", color="#7A1F1F")
    d.draw_process_box(FULL_X0, FULL_X1, None, t["del_title"], t["del_tag"], t["del_bul"], FULL_CHARS, dashed=True)

    d.advance(pt(20))
    total_h = d.y

    d.fig.set_size_inches(CANVAS_W / UNITS_PER_INCH, total_h / UNITS_PER_INCH)
    d.ax.set_ylim(total_h, -2)
    d.fig.savefig(outfile, dpi=200, facecolor="white", bbox_inches=None)
    plt.close(d.fig)
    print("wrote", outfile, "height units:", round(total_h, 1))


if __name__ == "__main__":
    langs = sys.argv[1:] or ["en", "pt"]
    for lg in langs:
        build(lg, f"process_{lg}.png")
