import { randomUUID } from 'node:crypto';
import { ServiceError } from './auth-service.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,status=422)=>{throw new ServiceError(code,status)};
function input(value){if(!value||Object.keys(value).some(k=>!['label','phone'].includes(k))||typeof value.label!=='string'||value.label.trim().length<1||value.label.trim().length>80||!/^\+7[067]\d{9}$/.test(value.phone??''))fail('VALIDATION_FAILED');return {label:value.label.trim(),phone:value.phone};}
export function createRecipientService(pool){
 return {
  async list(userId,{limit=25,cursor}={}){if(!Number.isInteger(limit)||limit<1||limit>100||(cursor!==undefined&&!uuid.test(cursor)))fail('VALIDATION_FAILED');const r=await pool.query('SELECT id,label,phone FROM saved_recipients WHERE user_id=$1 AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3',[userId,cursor??null,limit+1]);const rows=r.rows.slice(0,limit);return {items:rows,nextCursor:r.rows.length>limit?rows.at(-1).id:null};},
  async create(userId,value){const v=input(value);const user=await pool.query('SELECT id,role,blocked FROM users WHERE id=$1',[userId]);if(!user.rowCount||user.rows[0].role!=='client'||user.rows[0].blocked)fail('FORBIDDEN',403);try{const r=await pool.query('INSERT INTO saved_recipients(id,user_id,label,phone) VALUES($1,$2,$3,$4) RETURNING id,label,phone',[randomUUID(),userId,v.label,v.phone]);return r.rows[0];}catch(e){if(e.code==='23505')fail('RECIPIENT_ALREADY_SAVED',409);throw e;}},
  async update(userId,id,value){if(!uuid.test(id??''))fail('VALIDATION_FAILED');const v=input(value);try{const r=await pool.query('UPDATE saved_recipients SET label=$3,phone=$4,updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING id,label,phone',[id,userId,v.label,v.phone]);if(r.rowCount)return r.rows[0];}catch(e){if(e.code==='23505')fail('RECIPIENT_ALREADY_SAVED',409);throw e;}fail('RECIPIENT_NOT_FOUND',404);},
  async remove(userId,id){if(!uuid.test(id??''))fail('VALIDATION_FAILED');const r=await pool.query('DELETE FROM saved_recipients WHERE id=$1 AND user_id=$2',[id,userId]);if(!r.rowCount)fail('RECIPIENT_NOT_FOUND',404);},
 };
}
