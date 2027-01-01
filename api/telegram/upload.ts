import { handleServerlessApiRequest } from '../../server/serverlessApi';

export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  return handleServerlessApiRequest(request, 'vercel');
}
