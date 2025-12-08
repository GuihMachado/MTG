import { AppDataSource } from "../data-source.js";
import { Client } from "../models/client.js";

const clientRepository = AppDataSource.getRepository(Client);

async function getAllClients(): Promise<Client[]> {
    return await clientRepository.find();
}

async function getClientById(id: number): Promise<Client | null> {
    return await clientRepository.findOneBy({ id: id });
}
async function createClient(data: Partial<Client>): Promise<Client> {
    const client = new Client();
    
    client.name = data.name!;
    client.email = data.email!;
    client.isActive = data.isActive ?? true;
   
    return await clientRepository.save(client);
}

async function updateClient(id: number, data: Partial<Client>): Promise<Client | null> {
    const clientExisting = await clientRepository.findOneBy({ id: id });
    if (!clientExisting) {
        return null;
    }

    clientRepository.merge(clientExisting, data);

    return await clientRepository.save(clientExisting);
}

async function deleteClient(id: number): Promise<boolean> {
    const clientExisting = await clientRepository.findOneBy({ id: id });
    if (!clientExisting) {
        return false;
    }
    await clientRepository.remove(clientExisting);
    return true;
}

export default {
    getAllClients,
    getClientById,
    createClient,
    updateClient,
    deleteClient
};