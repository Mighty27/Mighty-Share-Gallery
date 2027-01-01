import { handleServerlessApiRequest } from '../../server/serverlessApi';

export default async function handler(req: Request): Promise<Response> {
  return handleServerlessApiRequest(req, 'netlify');
}
