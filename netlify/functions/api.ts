import firebaseConfig from '../../firebase-applet-config.json';
import { handleServerlessApiRequest } from '../../server/serverlessApi.js';

export default async function handler(req: Request): Promise<Response> {
  return handleServerlessApiRequest(req, 'netlify', {
    firebaseProjectId: firebaseConfig?.projectId,
  });
}
