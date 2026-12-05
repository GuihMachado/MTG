import type { Request, Response, NextFunction } from 'express';
import houseRulesService from '../services/house-rules-service.js';

async function getRules(req: Request, res: Response, next: NextFunction) {
    try {
        const rules = await houseRulesService.getRules(req.playgroup?.id);
        res.json(rules);
    } catch (error) {
        next(error);
    }
}

async function updateRules(req: Request, res: Response, next: NextFunction) {
    try {
        const rules = await houseRulesService.updateRules(req.body, req.playgroup?.id);
        res.json(rules);
    } catch (error) {
        next(error);
    }
}

async function resetRules(req: Request, res: Response, next: NextFunction) {
    try {
        const rules = await houseRulesService.resetRules(req.playgroup?.id);
        res.json(rules);
    } catch (error) {
        next(error);
    }
}

export default {
    getRules,
    updateRules,
    resetRules
};
