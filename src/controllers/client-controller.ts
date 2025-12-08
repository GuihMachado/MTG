import type { Request, Response, NextFunction } from 'express';
import clientRepository from '../repositories/client-repository.js';

async function getClients(req: Request, res: Response, next: NextFunction) {
    const clients = await clientRepository.getAllClients();
    res.json(clients);
}

async function getClient(req: Request, res: Response, next: NextFunction) {
    const id = Number(req.params.id);
    const client = await clientRepository.getClientById(id);
    
    if (client) {
        res.json(client);
    } else {
        res.status(404).json({ message: "Client not found" });
    }
}

async function createClient(req: Request, res: Response, next: NextFunction) {
    try {
        const newClient = await clientRepository.createClient(req.body);
        res.status(201).json(newClient);
    } catch (error) {
        next(error);
    }
}

async function updateClient(req: Request, res: Response, next: NextFunction) {
    const id = Number(req.params.id);
    const updatedClient = await clientRepository.updateClient(id, req.body);
    if (updatedClient) {
        res.json(updatedClient);
    } else {
        res.status(404).json({ message: "Client not found or could not be updated" });
    }
}

async function deleteClient(req: Request, res: Response, next: NextFunction) {
    const id = Number(req.params.id);
    const success = await clientRepository.deleteClient(id);
    if (success) {
        res.status(204).send();
    } else {
        res.status(404).json({ message: "Client not found or could not be deleted" });
    }
}

export default {
    getClients,
    getClient,
    createClient,
    updateClient,
    deleteClient
};