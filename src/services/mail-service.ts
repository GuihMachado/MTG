/**
 * Envio de email pela API HTTP do Brevo. SMTP não serve: o Render gratuito
 * bloqueia as portas de saída de SMTP, e HTTP passa em qualquer host.
 *
 * Fora de produção e sem BREVO_API_KEY, o email vira log no console — dá para
 * percorrer o fluxo inteiro do PIN localmente sem conta no Brevo.
 */

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

export type PinEmailReason = "welcome" | "recover";

/** Em produção, faltar a chave é deploy quebrado: melhor não subir. */
export function assertMailConfig(): void {
    if (process.env.NODE_ENV !== "production") return;
    if (!process.env.BREVO_API_KEY || !process.env.MAIL_FROM) {
        throw new Error("BREVO_API_KEY e MAIL_FROM precisam estar definidos em produção — sem eles ninguém recebe PIN.");
    }
}

function appUrl(): string {
    // FRONTEND_URL pode ser uma lista (CORS); o link do email usa a primeira.
    return (process.env.FRONTEND_URL ?? "").split(",")[0]?.trim() || "http://localhost:4200";
}

function content(name: string, pin: string, reason: PinEmailReason) {
    const intro = reason === "welcome"
        ? `Sua conta no MTG Track foi criada. Use o PIN abaixo no primeiro login — em seguida você cria o seu próprio.`
        : `Recebemos um pedido para recuperar o seu acesso ao MTG Track. Use o PIN abaixo para entrar e criar um novo.`;
    const subject = reason === "welcome" ? "Seu PIN de acesso ao MTG Track" : "Seu PIN para recuperar o acesso ao MTG Track";
    const footer = reason === "recover"
        ? "Se não foi você, ignore este e-mail: o seu PIN atual continua valendo."
        : "Se você não pediu esta conta, ignore este e-mail.";
    const url = appUrl();

    const text = `Olá, ${name}!\n\n${intro}\n\nPIN: ${pin}\n\nEle vale por 24 horas e só pode ser usado uma vez.\n${url}\n\n${footer}`;
    const html = `
<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:480px;margin:0 auto;color:#1b1726">
  <p>Olá, ${escapeHtml(name)}!</p>
  <p>${intro}</p>
  <p style="font-size:32px;font-weight:700;letter-spacing:10px;font-family:ui-monospace,monospace;text-align:center;margin:28px 0">${pin}</p>
  <p>Ele vale por <strong>24 horas</strong> e só pode ser usado uma vez.</p>
  <p><a href="${url}">Abrir o MTG Track</a></p>
  <p style="color:#6b6478;font-size:13px">${footer}</p>
</div>`;

    return { subject, text, html };
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

export async function sendPinEmail(to: string, name: string, pin: string, reason: PinEmailReason): Promise<void> {
    const { subject, text, html } = content(name, pin, reason);
    const apiKey = process.env.BREVO_API_KEY;

    if (!apiKey) {
        if (process.env.NODE_ENV === "production") {
            throw new Error("Envio de e-mail não configurado.");
        }
        console.log(`✉️  [sem BREVO_API_KEY] PIN de ${reason === "welcome" ? "boas-vindas" : "recuperação"} para ${to}: ${pin}`);
        return;
    }

    const response = await fetch(BREVO_URL, {
        method: "POST",
        headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
            sender: { email: process.env.MAIL_FROM, name: process.env.MAIL_FROM_NAME || "MTG Track" },
            to: [{ email: to, name }],
            subject,
            textContent: text,
            htmlContent: html,
        }),
    });

    if (!response.ok) {
        // O corpo do Brevo explica o motivo (remetente não verificado, chave
        // errada); fica no log do servidor, a tela recebe mensagem genérica.
        console.error(`Brevo recusou o envio (${response.status}):`, await response.text().catch(() => ""));
        throw new Error("Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos.");
    }
}
