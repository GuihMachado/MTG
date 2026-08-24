import Express from "express";
import collectionController from "../controllers/collection-controller.js";

const router = Express.Router();

router.get('/', collectionController.getCollection);
router.post('/', collectionController.addEntry);
router.patch('/:id', collectionController.updateEntry);
router.delete('/:id', collectionController.removeEntry);
router.post('/import', collectionController.importList);
router.post('/refresh-prices', collectionController.refreshPrices);

export default router;
