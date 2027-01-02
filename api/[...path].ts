import { handleServerlessApiRequest } from '../server/serverlessApi.js';

export const maxDuration = 30;

export async function GET(request: Request): Promise<Response> {
  return handleServerlessApiRequest(request, 'vercel');
}

export async function POST(request: Request): Promise<Response> {
  return handleServerlessApiRequest(request, 'vercel');
}

export async function PATCH(request: Request): Promise<Response> {
  return handleServerlessApiRequest(request, 'vercel');
}

export async function DELETE(request: Request): Promise<Response> {
  return handleServerlessApiRequest(request, 'vercel');
}
