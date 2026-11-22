import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Rectangle

fig, ax = plt.subplots(figsize=(9, 4.6), dpi=170)
ax.set_xlim(0, 100); ax.set_ylim(0, 52); ax.axis("off")
F = "DejaVu Sans"

def box(x, y, w, h, label="", fc="#ffffff", ec="#555555", fs=8, bold=False, rounded=True):
    p = FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.2,rounding_size=0.8" if rounded else "square,pad=0",
                       fc=fc, ec=ec, lw=1.1)
    ax.add_patch(p)
    if label:
        ax.text(x + w/2, y + h/2, label, ha="center", va="center", fontsize=fs, family=F,
                fontweight="bold" if bold else "normal")

box(0.5, 0.5, 99, 51, fc="#f7f7f7")
box(2, 45, 96, 5, "Mensajero WebRTC      Usuario: [ana]  Nodo: nodo1      Estado: conectado", fc="#dfe9f5", fs=8.5, bold=True)

# video
box(2, 8, 58, 35, fc="#ffffff")
ax.text(4, 41, "Zona de video", fontsize=8.5, family=F, fontweight="bold")
box(4, 14, 40, 24, "Video remoto (Bob)", fc="#222222", ec="#222222", fs=9)
ax.texts[-1].set_color("white")
box(46, 28, 12, 10, "Mi video", fc="#555555", ec="#555555", fs=8)
ax.texts[-1].set_color("white")
box(4, 9.5, 12, 3.6, "Llamar", fc="#c9ecd0", fs=8)
box(18, 9.5, 12, 3.6, "Colgar", fc="#f5c9c9", fs=8)
box(32, 9.5, 12, 3.6, "Silenciar", fc="#eeeeee", fs=8)
box(46, 9.5, 12, 3.6, "Cámara", fc="#eeeeee", fs=8)

# chat
box(62, 8, 36, 35, fc="#ffffff")
ax.text(64, 41, "Chat y archivos", fontsize=8.5, family=F, fontweight="bold")
box(64, 20, 32, 19, "", fc="#fafafa")
ax.text(65.5, 36, "Bob: Hola", fontsize=7.5, family=F)
ax.text(65.5, 33, "Ana: Hola, ¿me ves?", fontsize=7.5, family=F)
ax.text(65.5, 30, "Archivo: informe.pdf  ████████░░ 80 %", fontsize=7, family=F)
box(64, 15, 24, 3.6, "Escribe un mensaje…", fc="#ffffff", fs=7.5)
box(89.5, 15, 6.5, 3.6, "Enviar", fc="#dfe9f5", fs=7.5)
box(64, 10, 32, 3.6, "Adjuntar archivo (≥ 20 MB)", fc="#eeeeee", fs=7.5)

# barra inferior
box(2, 2, 96, 4.2, "Destinatario: [bob ▾]      Registro de eventos / errores: «Conexión establecida (connected)»", fc="#ececec", fs=7.8)
fig.savefig("interfaz.png", bbox_inches="tight", facecolor="white")
