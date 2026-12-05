import { AppDataSource } from "../data-source.js";
import { HouseRules } from "../models/house-rules.js";
import {
    BANLIST_CATEGORIES,
    type BanlistItem,
    type RuleSection,
    type UpdateHouseRules
} from "../interfaces/house-rules-interface.js";

// Conteúdo inicial e alvo do "Resetar padrão". Vive só aqui: o front não tem
// cópia, então não há como as duas pontas divergirem.
const DEFAULT_TITLE = "Regras da Casa";
const DEFAULT_SUBTITLE = "Acordos da mesa para as partidas de Commander";

const DEFAULT_SECTIONS: RuleSection[] = [
    {
        id: "mulligan",
        title: "1. Mulligan",
        icon: "refresh",
        content: "Todo mundo compra 7, avalia e pode baixar uma mão de graça uma vez. A partir do segundo mulligan vale a regra oficial (London Mulligan, devolvendo uma carta por mulligan extra).",
        listItems: [
            "Mão sem terreno ou só de terrenos pode ser mostrada e trocada de graça.",
            "Decida o mulligan antes de ver a mão de quem joga depois de você."
        ]
    },
    {
        id: "proxies",
        title: "2. Política de Proxies",
        icon: "printer",
        content: "Proxies são bem-vindas: ninguém precisa gastar caro para jogar. A proxy deve representar uma carta que você possui ou pretende adquirir, com imagem legível.",
        listItems: [
            "Proxy em preto e branco vale, desde que o nome e o texto estejam legíveis.",
            "Deck 100% proxy é permitido para testar antes de comprar."
        ],
        warningNote: "Proxies valem para jogos da mesa; em loja ou torneio, siga as regras do local."
    },
    {
        id: "combos",
        title: "3. Combos e Loops Infinitos",
        icon: "infinity",
        content: "Combos que fecham o jogo são permitidos. Demonstrou o loop e o resultado final, resolve — ninguém precisa repetir as etapas cinquenta vezes.",
        listItems: [
            "Anuncie o combo e o estado final da mesa.",
            "Loop sem condição de vitória não pode travar a partida (regra de empate oficial)."
        ]
    },
    {
        id: "scoop",
        title: "4. Concessão (Scoop)",
        icon: "surrender",
        content: "Conceder é um direito, mas na hora certa: fora da resolução de mágicas e habilidades. Sair da mesa para negar um trigger ou um roubo de criatura é anti-jogo.",
        listItems: [
            "Suas permanentes saem da mesa com você, como manda a regra.",
            "Avise a mesa antes de sair para outra rodada poder começar."
        ]
    },
    {
        id: "comunicacao",
        title: "5. Comunicação e Takebacks",
        icon: "chat",
        content: "Informação pública é pública: contagem de mão, vida e cemitério devem ser respondidas com precisão. Jogada precipitada pode voltar se nenhuma informação nova foi revelada.",
        listItems: [
            "Voltou uma jogada depois de ver uma carta nova? Não vale.",
            "Política e ameaças de mesa fazem parte do Commander — blefe é permitido, mentir sobre regra não."
        ]
    },
    {
        id: "poder",
        title: "6. Nível de Poder",
        icon: "power",
        content: "Antes da partida, alinhem o nível dos decks (sessão zero rápida). O objetivo é todo mundo jogar de verdade — nem stomp, nem mesa refém de um deck muito acima.",
        listItems: [
            "Fale turno médio de vitória, quantidade de tutores e combos do deck.",
            "cEDH só quando a mesa inteira topar."
        ],
        warningNote: "Deck muito acima do combinado pode ser convidado a trocar na próxima partida."
    }
];

export class HouseRulesService {
    private houseRulesRepository = AppDataSource.getRepository(HouseRules);

    /**
     * Com playgroup: o documento dele. Sem (chave desligada): o documento de
     * sempre, a linha de menor id. Nos dois casos, a primeira leitura cria o
     * documento padrão (seed preguiçoso, sem script nem hook de boot).
     */
    async getRules(playgroupId?: string) {
        if (playgroupId) {
            const own = await this.houseRulesRepository.findOne({ where: { playgroup: { id: playgroupId } } });
            if (own) return own;
            const fresh = this.applyDefault(new HouseRules());
            fresh.playgroup = { id: playgroupId } as HouseRules["playgroup"];
            try {
                await this.houseRulesRepository.save(fresh);
                return (await this.houseRulesRepository.findOne({ where: { id: fresh.id } }))!;
            } catch (error) {
                // Duas primeiras leituras ao mesmo tempo: a outra criou antes
                // (uq_house_rules_playgroup). Vale a dela.
                const created = await this.houseRulesRepository.findOne({ where: { playgroup: { id: playgroupId } } });
                if (created) return created;
                throw error;
            }
        }

        const existing = await this.houseRulesRepository.find({ order: { id: "ASC" }, take: 1 });
        if (existing.length > 0) return existing[0]!;

        return await this.houseRulesRepository.save(this.applyDefault(new HouseRules()));
    }

    async updateRules(data: UpdateHouseRules, playgroupId?: string) {
        this.validate(data);

        const rules = await this.getRules(playgroupId);
        rules.title = data.title.trim();
        rules.subtitle = (data.subtitle ?? "").trim();
        rules.sections = data.sections;
        rules.banlist = data.banlist;

        // lastUpdated atualiza sozinho via @UpdateDateColumn.
        return await this.houseRulesRepository.save(rules);
    }

    async resetRules(playgroupId?: string) {
        const rules = await this.getRules(playgroupId);
        return await this.houseRulesRepository.save(this.applyDefault(rules));
    }

    private applyDefault(rules: HouseRules) {
        rules.title = DEFAULT_TITLE;
        rules.subtitle = DEFAULT_SUBTITLE;
        // Cópia profunda: a linha salva não pode compartilhar referência com o default.
        rules.sections = structuredClone(DEFAULT_SECTIONS);
        rules.banlist = [];
        return rules;
    }

    private validate(data: UpdateHouseRules) {
        if (!data || typeof data !== "object") {
            throw new Error("Corpo da requisição inválido.");
        }
        if (typeof data.title !== "string" || data.title.trim().length === 0) {
            throw new Error("O título das regras é obrigatório.");
        }
        if (data.subtitle !== undefined && typeof data.subtitle !== "string") {
            throw new Error("O subtítulo deve ser um texto.");
        }
        if (!Array.isArray(data.sections)) {
            throw new Error("As seções devem ser uma lista.");
        }
        if (!Array.isArray(data.banlist)) {
            throw new Error("A banlist deve ser uma lista.");
        }

        for (const section of data.sections) {
            this.validateSection(section);
        }
        for (const item of data.banlist) {
            this.validateBanlistItem(item);
        }
    }

    private validateSection(section: RuleSection) {
        if (!section || typeof section !== "object") {
            throw new Error("Seção de regra inválida.");
        }
        if (typeof section.id !== "string" || section.id.length === 0) {
            throw new Error("Toda seção precisa de um id.");
        }
        if (typeof section.title !== "string" || section.title.trim().length === 0) {
            throw new Error("Toda seção precisa de um título.");
        }
        if (typeof section.icon !== "string") {
            throw new Error(`A seção "${section.title}" tem um ícone inválido.`);
        }
        if (typeof section.content !== "string") {
            throw new Error(`A seção "${section.title}" tem um conteúdo inválido.`);
        }
        if (section.listItems !== undefined &&
            (!Array.isArray(section.listItems) || section.listItems.some(item => typeof item !== "string"))) {
            throw new Error(`A seção "${section.title}" tem itens de lista inválidos.`);
        }
        if (section.warningNote !== undefined && typeof section.warningNote !== "string") {
            throw new Error(`A seção "${section.title}" tem um aviso inválido.`);
        }
    }

    private validateBanlistItem(item: BanlistItem) {
        if (!item || typeof item !== "object") {
            throw new Error("Item da banlist inválido.");
        }
        if (typeof item.id !== "string" || item.id.length === 0) {
            throw new Error("Todo item da banlist precisa de um id.");
        }
        if (typeof item.cardName !== "string" || item.cardName.trim().length === 0) {
            throw new Error("Todo item da banlist precisa do nome da carta.");
        }
        if (typeof item.reason !== "string") {
            throw new Error(`A carta "${item.cardName}" tem um motivo inválido.`);
        }
        if (!BANLIST_CATEGORIES.includes(item.category)) {
            throw new Error(`A carta "${item.cardName}" tem uma categoria inválida.`);
        }
        if (item.imageUrl !== undefined && typeof item.imageUrl !== "string") {
            throw new Error(`A carta "${item.cardName}" tem uma URL de imagem inválida.`);
        }
    }
}

export default new HouseRulesService();
