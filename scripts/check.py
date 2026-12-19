import re, subprocess, sys
from pathlib import Path

def git(*args, data=None):
    return subprocess.check_output(['git', *args], input=data)

SECRET = '-----BEGIN ([A-Z0-9 ]+ )?PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{40,}|AKIA[A-Z0-9]{16}'

def verify(msg):
    if re.search(SECRET.encode(), msg):
        sys.exit('Possible secret in commit message')
    trailers = git('interpret-trailers','--parse',data=msg).decode().splitlines()
    def field(key):
        values = [v.strip() for line in trailers for k,_,v in [line.partition(':')] if k.lower()==key.lower()]
        if len(values)!=1:
            sys.exit('Expected one '+key+' trailer')
        return values[0]
    ident = field('Agent-ID')
    role = field('Agent-Role')
    kind = field('Agent-Type')
    fixed = {'CTO-01':'CTO','CEO-01':'CEO Office','QA-01':'QA','DESIGN-01':'Product Design','HUMAN-01':'Founder'}
    temp = {'BE':'Backend','WEB':'Web','MOB':'Mobile','TEST':'Testing','DB':'Database'}
    prefix,_,uid = ident.partition('-')
    if kind=='Permanent':
        valid = fixed.get(ident)==role
    else:
        valid = kind=='Temporary' and temp.get(prefix)==role and re.fullmatch('[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}',uid)
    if not valid or not re.fullmatch('CRIC-[1-9][0-9]*',field('Task-ID')) or not re.match(r'\['+re.escape(ident)+r'\] \S',msg.decode()):
        sys.exit('Invalid commit attribution. See docs/COMMITS.md')

def scan(tree):
    for name in git('ls-tree','-r','-z','--name-only',tree).split(b'\0'):
        if re.search(rb'(^|/)(\.env[^/]*|\.aws|\.ssh|private|\.codex|\.agents|[^/]*\.(key|pem))(/|$)',name):
            sys.exit('Private path in commit')
    result = subprocess.run(['git','grep','-qE','-e',SECRET,tree,'--'])
    if result.returncode!=1:
        sys.exit('Possible secret or scan failure')

if len(sys.argv)==2:
    verify(git('stripspace','--strip-comments',data=Path(sys.argv[1]).read_bytes()))
    scan(git('write-tree').decode().strip())
else:
    for sha in git('rev-list',sys.argv[1]+'..'+sys.argv[2]).decode().split():
        verify(git('show','-s','--format=%B',sha))
        scan(sha)
