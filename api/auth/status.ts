import { handleServerlessApiRequest } from '../../server/serverlessApi.js';

export const maxDuration = 15;

export async function GET(request: Request): Promise<Response> {
  return handleServerlessApiRequest(request, 'vercel');
}
