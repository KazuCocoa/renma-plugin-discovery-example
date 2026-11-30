"""Install locally and drive the helper with scripted Responses API tool calls."""
import json
import os
from pathlib import Path
import shlex
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

repo = Path(__file__).resolve().parents[1]
observations = []
commands = []
markers = ['Resolve the plugin root', 'BM25: draft, release, notes',
           'Group merged changes by audience.', 'one sentence per user-visible change']


class Endpoint(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        seen = json.dumps(body['input'], ensure_ascii=False)
        n = len(observations)
        observations.append(dict(discoveryListings=seen.count('renma-discovery:discovery:'),
                                 payloadNames=[p.parent.name for p in (repo/'plugin/library/skills').glob('*/SKILL.md') if p.parent.name in seen],
                                 visibleMarkers=[m for m in markers if m in seen]))
        events = []
        if n < len(commands):
            item=dict(type='function_call',name='exec_command',call_id='call_'+str(n),arguments=json.dumps(dict(cmd=commands[n])))
        else:
            item=dict(type='message',id='msg_final',role='assistant',content=[dict(type='output_text',text='Probe complete.')])
        events.append(dict(type='response.output_item.done',item=item))
        events.append(dict(type='response.completed',response=dict(id='resp_'+str(n),status='completed',output=[item])))
        data=''.join('data: '+json.dumps(e)+'\n\n' for e in events).encode()
        self.send_response(200)
        self.send_header('Content-Type','text/event-stream')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)


with tempfile.TemporaryDirectory() as scratch:
    home = Path(scratch)/'codex'
    home.mkdir()
    env=dict(os.environ,CODEX_HOME=str(home))
    def run(*args):
        return subprocess.run(['codex',*args],cwd=scratch,env=env,check=True,capture_output=True,text=True,timeout=60).stdout
    run('plugin','marketplace','add',str(repo),'--json')
    installed=Path(json.loads(run('plugin','add','renma-discovery@renma-lab','--json'))['installedPath'])
    commands.extend(['cat '+shlex.quote(str(installed/'skills/discovery/SKILL.md')),
                     'node '+shlex.quote(str(installed/'discover.ts'))+" 'draft release notes'",
                     'cat '+shlex.quote(str(installed/'library/skills/release-notes/SKILL.md')),
                     'cat '+shlex.quote(str(installed/'library/skills/release-notes/format.md'))])
    server=HTTPServer(('127.0.0.1',0),Endpoint)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        run('exec','--skip-git-repo-check','--ephemeral','-s','read-only','-m','gpt-5.4',
            '-c','model_provider="probe"','-c','model_providers.probe.name="Local probe"',
            '-c','model_providers.probe.wire_api="responses"','-c',f'model_providers.probe.base_url="http://127.0.0.1:{server.server_port}/v1"',
            'Draft release notes')
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.stderr[-3000:])
    finally:
        server.shutdown()
    print(json.dumps(observations,indent=2))
    if len(observations)!=5 or observations[0]['discoveryListings']!=1 or observations[0]['payloadNames'] or any(o['visibleMarkers']!=markers[:n] for n,o in enumerate(observations)):
        raise SystemExit('Unexpected Codex visibility')
