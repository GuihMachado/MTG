import Express from "express";
import clientController from "../controllers/user-controller.js";

const router = Express.Router();

router.get('/:id', clientController.getUser);
router.get('/', clientController.getUsers);
router.post('/', clientController.createUser);
router.put('/:id', clientController.updateUser);
router.delete('/:id', clientController.deleteUser);

export default router;