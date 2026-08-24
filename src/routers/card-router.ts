import Express from "express";
import cardController from "../controllers/card-controller.js";
import importController from "../controllers/import-controller.js";

const router = Express.Router();

router.get('/search', cardController.getCardByName);
router.get('/image', cardController.getImageCard);

// Coleção: impressões de uma carta (seletor de edição), resolução de lista em
// lote e busca de deck em site externo.
router.get('/prints', importController.prints);
router.post('/resolve', importController.resolveLines);
router.post('/deck-url', importController.fromUrl);


export default router;