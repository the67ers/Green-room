import * as eventControls from '../app/api/event-controls/route';
import * as polls from '../app/api/polls/route';
import * as checkin from '../app/api/checkin/route';
import * as signup from '../app/api/signup/route';
import * as history from '../app/api/history/route';
import * as admin from '../app/api/admin/route';
import * as accounts from '../app/api/accounts/route';
import * as tournament from '../app/api/tournament/route';
import * as settings from '../app/api/settings/route';
export default {async fetch(request: Request){
  if(new URL(request.url).pathname==='/api/event-controls')return request.method==='GET'?eventControls.GET(request):request.method==='POST'?eventControls.POST(request):new Response('Method not allowed',{status:405});
  if(new URL(request.url).pathname==='/api/polls')return request.method==='GET'?polls.GET(request):request.method==='POST'?polls.POST(request):new Response('Method not allowed',{status:405});
  if(new URL(request.url).pathname==='/api/settings')return request.method==='PATCH'?settings.PATCH(request):new Response('Method not allowed',{status:405});
  if(new URL(request.url).pathname==='/api/signup')return request.method==='POST'?signup.POST(request):new Response('Method not allowed',{status:405});
  const routes: Record<string,(request:Request)=>Promise<Response>> = new URL(request.url).pathname==='/api/admin'
    ? {GET:admin.GET,POST:admin.POST,PATCH:admin.PATCH,DELETE:admin.DELETE}
    : new URL(request.url).pathname==='/api/accounts'?{GET:accounts.GET,POST:accounts.POST,PATCH:accounts.PATCH,DELETE:accounts.DELETE}:new URL(request.url).pathname==='/api/checkin'?{POST:checkin.POST,PATCH:checkin.PATCH,DELETE:checkin.DELETE}:new URL(request.url).pathname==='/api/history'?{GET:history.GET}:{GET:tournament.GET,PUT:tournament.PUT,DELETE:tournament.DELETE};
  if(new URL(request.url).pathname==='/api/tournament'&&request.method==='POST')return tournament.POST(request);
  const handler=routes[request.method];return handler?handler(request):new Response('Method not allowed',{status:405});
}};
