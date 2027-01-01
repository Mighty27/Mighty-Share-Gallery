import { handleServerlessApiRequest } from '../../../server/serverlessApi';

export const maxDuration = 30;

export async function GET(request: Request): Promise<Response> {
  return handleServerlessApiRequest(request, 'vercel');
}
