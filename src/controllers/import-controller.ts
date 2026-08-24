import type { Request, Response, NextFunction } from 'express';
import importService from '../services/import-service.js';
import type { ResolveLine } from '../interfaces/collection-interface.js';

/** Teto de linhas por requisição: uma lista de Commander tem 100. */
const MAX_LINES = 400;

/**
 * Resolve as linhas que o front já quebrou. O parser é puro e mora no front
 * (com teste); aqui entra só o que precisa de rede — e precisa vir do servidor
 * para o limite da Scryfall ser respeitado por um único cliente.
 */
async function resolveLines(req: Request, res: Response, next: NextFunction) {
    try {
        const lines = (req.body?.lines ?? []) as ResolveLine[];

        if (!Array.isArray(lines) || lines.length === 0) {
            res.status(400).json({ message: "Nenhuma linha para ler." });
            return;
        }

        if (lines.length > MAX_LINES) {
            res.status(400).json({ message: `Lista longa demais (máximo de ${MAX_LINES} linhas).` });
            return;
        }

        const sanitized: ResolveLine[] = lines.map((line, index) => ({
            line: Number.isFinite(line?.line) ? Number(line.line) : index + 1,
            raw: String(line?.raw ?? ''),
            quantity: Math.max(1, Math.trunc(Number(line?.quantity) || 1)),
            name: String(line?.name ?? '').trim(),
            setCode: line?.setCode ? String(line.setCode) : null,
            collectorNumber: line?.collectorNumber ? String(line.collectorNumber) : null,
            foil: line?.foil === true,
            section: line?.section ? String(line.section) : 'main',
        }));

        res.json(await importService.resolveLines(sanitized.filter(line => line.name.length > 0)));
    } catch (error) {
        next(error);
    }
}

/** Impressões de uma carta, com preço em cada uma — o seletor de edição. */
async function prints(req: Request, res: Response, next: NextFunction) {
    try {
        const name = String(req.query.name ?? '').trim();

        if (!name) {
            res.status(400).json({ message: "Nome da carta é obrigatório" });
            return;
        }

        // `lang=all` é o terceiro segmento do controle de idioma ("Outro").
        const allLanguages = String(req.query.lang ?? '') === 'all';
        res.json(await importService.printsOf(name, allLanguages));
    } catch (error: any) {
        if (error?.message === "Carta não encontrada no Scryfall.") {
            res.status(404).json({ message: error.message });
            return;
        }
        next(error);
    }
}

/**
 * Busca a lista de um deck externo. Responde 400 com a mensagem da fonte
 * (Moxfield exige autorização, link errado, deck privado) porque a tela mostra
 * essa frase ao lado do campo — é aviso de uso, não falha do servidor.
 */
async function fromUrl(req: Request, res: Response, next: NextFunction) {
    try {
        const url = String(req.body?.url ?? '').trim();

        if (!url) {
            res.status(400).json({ message: "Cole o link do deck." });
            return;
        }

        res.json(await importService.fetchFromUrl(url));
    } catch (error: any) {
        if (error?.message) {
            res.status(400).json({ message: error.message });
            return;
        }
        next(error);
    }
}

export default { resolveLines, prints, fromUrl };
