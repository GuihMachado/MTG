import Express from "express";
import clientController from "../controllers/user-controller.js";
import { requirePlaygroup } from "../middlewares/playgroup-middleware.js";

const router = Express.Router();

router.get('/:id', clientController.getUser);
// A lista é a escolha de jogadores: membros do playgroup ativo.
router.get('/', requirePlaygroup, clientController.getUsers);
router.put('/:id', clientController.updateUser);
router.delete('/:id', clientController.deleteUser);

export default router;