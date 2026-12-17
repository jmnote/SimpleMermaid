#!/usr/bin/env python3
"""Test the upstream-only staged sequence integration, using a mock module by default.
Set REAL_MERMAID=1 to load the actual default Mermaid module over the network.
Requires Python Playwright and a Chromium installation.
"""
from pathlib import Path
import os,re
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
res=root/'resources'
blocks=re.findall(r'<mermaid[^>]*>(.*?)</mermaid>',(root/'tests/sequence.mediawiki').read_text(),re.S)
mock='''export default {initialize(){},async render(id,src){await new Promise(r=>setTimeout(r,src.includes('Implementation')?220:25));if(src.includes('INTENTIONAL_ERROR'))throw Error('Stage failed');return {svg:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 200"><text x="20" y="40">${src.includes('Published')?'Published':src.includes('Implementation')?'Implementation':src.includes('Proposal')?'Proposal':src.includes('Complete')?'Pie':'Plain'}</text></svg>`};}};'''
with sync_playwright() as pw:
    opts={'headless':True,'args':['--no-sandbox']}
    if os.environ.get('CHROMIUM'):opts['executable_path']=os.environ['CHROMIUM']
    b=pw.chromium.launch(**opts);p=b.new_page(viewport={'width':1100,'height':900});p.set_default_timeout(20000)
    errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    if not os.environ.get('REAL_MERMAID'):
        p.route('**/mermaid.esm.min.mjs',lambda route:route.fulfill(status=200,content_type='text/javascript',headers={'Access-Control-Allow-Origin':'*'},body=mock))
    css=(res/'ext.simpleMermaid.less').read_text().split('/* Generic staged diagrams:',1)[1].split('*/',1)[1]
    p.set_content('<style>body{font-family:sans-serif}.simple-mermaid{position:relative;width:100%;border:1px solid #ddd;margin:10px}.simple-mermaid-viewport{position:relative}.simple-mermaid-actions{position:absolute;right:0}.simple-mermaid-scroll{overflow:auto}.simple-mermaid-stage{display:flex}.simple-mermaid-canvas svg{display:block}'+css+'</style><main></main>')
    p.evaluate('''blocks=>{window.modules={};window.require=k=>modules[k];modules['./icons.json']={};window.mw={hook:()=>({add:fn=>{window.mountDiagrams=fn;fn()}})};window.addView=(id,src,group)=>{let e=document.createElement('div');e.id=id;e.className='simple-mermaid mermaid';e.dataset.simpleMermaid='1';if(group!==null)e.dataset.sequenceGroup=group;e.textContent=src;document.querySelector('main').append(e)};addView('one',blocks[0],'project');addView('two',blocks[1],'project');addView('independent',blocks[2],null);addView('bad',blocks[0].replace('stage plan "Plan"','stage plan "Changed"'),'project');addView('plain','flowchart LR\\n  A-->B',null)}''',blocks)
    p.add_script_tag(content="(function(){const module={exports:{}};\n"+(res/'sequence.js').read_text()+"\nwindow.modules['./sequence.js']=module.exports;})();")
    p.add_script_tag(content=(res/'ext.simpleMermaid.js').read_text())
    def wait(stage):p.wait_for_function('stage=>["one","two"].every(id=>{const e=document.getElementById(id);return e.dataset.renderedStage===stage&&e.dataset.mermaidState==="rendered"})',arg=stage)
    def select(view,stage):p.locator(f'#{view} [data-sequence-stage="{stage}"]').click()
    wait('plan');assert p.locator('#bad').get_attribute('data-mermaid-state')=='error';p.wait_for_function('document.querySelector("#plain").dataset.mermaidState==="rendered"')
    select('one','build');select('two','release');wait('release');p.wait_for_timeout(300)
    assert p.locator('#independent').get_attribute('data-selected-stage')=='plan'
    assert p.locator('#one .simple-mermaid-canvas').inner_text().find('Published')>=0
    p.locator('#one').get_by_role('button',name='Open diagram').click();assert p.locator('dialog[open]').count()==1
    p.locator('dialog[open] [data-sequence-stage="build"]').click();wait('build');p.evaluate('window.dispatchEvent(new Event("beforeprint"))');assert p.locator('dialog[open]').count()==0
    p.emulate_media(media='print');assert p.locator('#one .simple-mermaid-sequence-status').is_visible();assert not p.locator('#one [data-sequence-stage="plan"]').is_visible();p.emulate_media(media='screen')
    p.evaluate('document.querySelector("#one").remove()');p.wait_for_timeout(100);select('two','plan');p.wait_for_function('document.querySelector("#two").dataset.renderedStage==="plan"')
    assert not errors,errors;b.close()
print('PASS: synchronization, independent sequences, validation, rapid selection, plain diagram, fullscreen, selected-stage print and removal')
