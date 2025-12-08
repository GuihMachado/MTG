import Express from "express";
import clientController from "../controllers/client-controller.js";

const router = Express.Router();

router.get('/:id', clientController.getClient);
router.get('/', clientController.getClients);
router.post('/', clientController.createClient);
router.put('/:id', clientController.updateClient);
router.delete('/:id', clientController.deleteClient);

export default router;