import Express from "express";
import playgroupController from "../controllers/playgroup-controller.js";

const router = Express.Router();

router.get('/', playgroupController.list);
router.post('/', playgroupController.create);
router.get('/:id', playgroupController.detail);
router.patch('/:id', playgroupController.rename);

export default router;
