import { ServiceError } from '../auth-service.mjs';
export function createRecipientController(recipients){return {
 list:async(req,res)=>{if(Object.keys(req.query).some(k=>!['limit','cursor'].includes(k)))throw new ServiceError('VALIDATION_FAILED',422);res.json(await recipients.list(req.user.id,{limit:req.query.limit===undefined?25:Number(req.query.limit),cursor:req.query.cursor}));},
 create:async(req,res)=>res.status(201).json(await recipients.create(req.user.id,req.body)),
 update:async(req,res)=>res.json(await recipients.update(req.user.id,req.params.recipientId,req.body)),
 remove:async(req,res)=>{await recipients.remove(req.user.id,req.params.recipientId);res.status(204).end();},
};}
