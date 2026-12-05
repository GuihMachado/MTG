import Express from "express";
import playgroupController from "../controllers/playgroup-controller.js";

const router = Express.Router();

router.get('/', playgroupController.list);
router.post('/', playgroupController.create);
router.get('/:id', playgroupController.detail);
router.patch('/:id', playgroupController.rename);
router.delete('/:id', playgroupController.remove);
router.post('/:id/invite/renew', playgroupController.renewInvite);
router.patch('/:id/members/:userId', playgroupController.setRole);
router.delete('/:id/members/:userId', playgroupController.removeMember);
router.post('/:id/leave', playgroupController.leave);
router.post('/:id/transfer', playgroupController.transfer);

export default router;
