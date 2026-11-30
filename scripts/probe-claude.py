"""Script Claude Code's model replies on loopback and record only package markers."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

plugin = Path(__file__).resolve().parents[1] / 'plugin'
bootstrap = 'skills/discovery/SKILL.md'
fallback = 'CATALOG.md'
selected = 'library/skills/release-notes/SKILL.md'
reference = 'library/skills/release-notes/format.md'
reads = [bootstrap, fallback, selected, reference]
markers = ['Resolve the plugin root', '# Documentation workflows', 'Group merged changes by audience.', 'one sentence per user-visible change']
observations = []


class Endpoint(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if not self.path.split('?')[0].endswith('/messages'):
            self.send_error(404)
            return
        seen = json.dumps(body, ensure_ascii=False)
        n = len(observations)
        observations.append(dict(discoveryListings=seen.count('renma-discovery:discovery'),
                                 payloadNames=[p.parent.name for p in (plugin/'library/skills').glob('*/SKILL.md') if p.parent.name in seen],
                                 bodyMarkers=[p for p,m in zip(reads,markers) if m in seen]))
        tool = n < len(reads)
        block = dict(type='tool_use', id='tool_'+str(n), name='Read', input={}) if tool else dict(type='text',text='')
        delta = dict(type='input_json_delta',partial_json=json.dumps(dict(file_path=str(plugin/reads[n])))) if tool else dict(type='text_delta',text='Probe complete.')
        events = [
            ('message_start',dict(message=dict(id='msg_'+str(n),type='message',role='assistant',model=body['model'],content=[],stop_reason=None,usage=dict(input_tokens=1,output_tokens=0)))),
            ('content_block_start',dict(index=0,content_block=block)),('content_block_delta',dict(index=0,delta=delta)),
            ('content_block_stop',dict(index=0)),('message_delta',dict(delta=dict(stop_reason='tool_use' if tool else 'end_turn',stop_sequence=None),usage=dict(output_tokens=1))),
            ('message_stop',{})]
        data=''.join(f'event: {event}\ndata: {json.dumps(dict(type=event,**fields))}\n\n' for event,fields in events).encode()
        self.send_response(200)
        self.send_header('Content-Type','text/event-stream')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)


with tempfile.TemporaryDirectory() as scratch:
    server=HTTPServer(('127.0.0.1',0),Endpoint)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    env=dict(PATH=os.environ['PATH'],HOME=scratch,CLAUDE_CONFIG_DIR=scratch,ANTHROPIC_API_KEY='local-probe',
             ANTHROPIC_BASE_URL=f'http://127.0.0.1:{server.server_port}',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1')
    cli=os.environ.get('CLAUDE_CLI','claude')
    run=subprocess.run([cli,'--setting-sources','','--plugin-dir',str(plugin),'--tools','Read,Skill','--allowedTools','Read',
                        '--add-dir',str(plugin),'--no-session-persistence','-p','Draft release notes'],
                       cwd=scratch,env=env,capture_output=True,text=True,timeout=60)
    server.shutdown()
    print(json.dumps(observations,indent=2))
    if run.returncode or len(observations)!=5 or observations[0]['bodyMarkers'] or observations[0]['payloadNames'] or observations[0]['discoveryListings']!=1 or any(o['bodyMarkers']!=reads[:n] for n,o in enumerate(observations)):
        raise SystemExit('Unexpected observations: '+run.stdout[-400:]+run.stderr[-400:])
