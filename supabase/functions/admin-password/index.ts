// Deploy as admin-password. The service key stays in the Edge runtime.
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const reply = (status: number, message: string) =>
  Response.json({ message }, { status, headers })

type Staff = {
  id: string
  structure_id: string
  auth_user_id: string
  employee_roles: {role:string}[] | {role:string}
}

function role(person: Staff) {
  const roles = person.employee_roles
  return Array.isArray(roles) ? roles.length === 1 ? roles[0].role : null : roles?.role
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, {headers})
  if (req.method !== 'POST') return reply(405,'Méthode refusée.')
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const token = req.headers.get('Authorization')
  if (!url || !key) return reply(503,'Service indisponible.')
  if (!token?.startsWith('Bearer ')) return reply(401,'Reconnectez-vous.')
  const denied = () => reply(403,'Modification non autorisée pour ce compte.')
  const admin = {apikey:key, Authorization:'Bearer '+key}
  try {
    const input = await req.json().catch(()=>null)
    const {employeeId,password} = input ?? {}
    if (typeof employeeId !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(employeeId))
      return reply(400,'Compte invalide.')
    if (typeof password !== 'string' || password.trim().length < 12 || new TextEncoder().encode(password).length > 72)
      return reply(400,'Utilisez au moins 12 caractères et au maximum 72 octets.')

    const identity = await fetch(url+'/auth/v1/user',{headers:{apikey:key,Authorization:token}})
    if (!identity.ok) return reply(401,'Session expirée. Reconnectez-vous.')
    const user = await identity.json()
    if (!user.id || user.is_anonymous) return denied()
    async function find(filter: string, value: string): Promise<Staff|null> {
      const search = new URLSearchParams({
        select:'id,structure_id,auth_user_id,employee_roles(role)',
        [filter]:'eq.'+value, account_status:'eq.active', is_active:'eq.true', limit:'2'
      })
      const res = await fetch(url+'/rest/v1/employees?'+search,{headers:admin})
      if (!res.ok) throw new Error('Lecture impossible')
      const rows = await res.json()
      return rows.length === 1 ? rows[0] : null
    }
    const actor = await find('auth_user_id',user.id)
    if (!actor?.structure_id || role(actor)!=='admin') return denied()
    const target = await find('id',employeeId)
    if (!target?.auth_user_id || target.auth_user_id===user.id || !target.structure_id ||
        !['employee','manager'].includes(role(target) ?? '') ||
        (target.structure_id!==actor.structure_id && user.app_metadata?.sygopia_super_admin!==true))
      return denied()
    const endpoint = url+'/auth/v1/admin/users/'+encodeURIComponent(target.auth_user_id)
    const account = await fetch(endpoint,{headers:admin})
    if (!account.ok || (await account.json()).app_metadata?.sygopia_super_admin===true) return denied()
    const result = await fetch(endpoint,{
      method:'PUT', headers:{...admin,'Content-Type':'application/json'},
      body:JSON.stringify({password})
    })
    if (!result.ok) return reply(422,'Mot de passe refusé par Supabase. Choisissez un autre mot de passe.')
    console.info('admin_password_changed',{actor:actor.id,employee:target.id})
    return reply(200,'Mot de passe modifié.')
  } catch {
    return reply(503,'Service indisponible. Réessayez plus tard.')
  }
})
