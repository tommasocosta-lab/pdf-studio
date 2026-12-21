"""Integration test: requires Chromium, Python playwright, reportlab, pypdf and a local build."""
from pathlib import Path
import tempfile, os, time
import threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from pypdf import PdfReader
def wait(page,expression,timeout=30000):
    end=time.monotonic()+timeout/1000
    while time.monotonic()<end:
        if page.evaluate(expression):return
        time.sleep(.12)
    raise AssertionError(expression+" | Status: "+page.locator("#status").inner_text())
ROOT=Path(__file__).resolve().parents[1]
def fixture(path):
    c=canvas.Canvas(str(path),pagesize=A4)
    c.setFont('Helvetica',20);c.drawString(75,740,'Ciao Bayes! Un documento di prova.')
    c.setFont('Helvetica',12);c.drawString(75,700,'La statistica bayesiana è divertente.')
    c.drawString(75,655,'Nome:');c.acroForm.textfield(name='Nome',x=125,y=645,width=200,height=20,value='Iniziale',borderWidth=1)
    c.acroForm.checkbox(name='Consenso',x=75,y=600,checked=False);c.drawString(105,605,'Consenso')
    c.showPage();c.setFont('Helvetica',20);c.drawString(75,740,'Seconda pagina Bayes')
    c.showPage();c.setPageSize((400,500));c.setFont('Helvetica',16);c.drawString(30,420,'Terza pagina');c.save()
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
with tempfile.TemporaryDirectory() as work:
    src=Path(work)/'fixture.pdf';fixture(src)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT/'dist')))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url='http://127.0.0.1:%s/'%server.server_port
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,headless=True,args=['--no-sandbox'])
        context=browser.new_context(accept_downloads=True,viewport={'width':1450,'height':1000})
        page=context.new_page();errors=[]
        page.on('pageerror',lambda e: (errors.append(str(e)),print('PAGE ERROR',e,flush=True)))
        page.on('console',lambda msg: print('CONSOLE',msg.type,msg.text,flush=True) if msg.type in ('error','warning') else None)
        page.on('dialog',lambda dialog:dialog.accept())
        page.goto(url)
        page.locator('#file').set_input_files(str(src))
        wait(page,"document.querySelector('#num').textContent === '/ 3' && !document.querySelector('#save').disabled")
        page.locator('#textLayer span').first.wait_for()
        assert 'Ciao Bayes' in page.locator('#textLayer').inner_text()
        print('PASS open/render/selectable text',flush=True)
        if os.environ.get('PDF_STUDIO_SCREENSHOT'):page.screenshot(path=os.environ['PDF_STUDIO_SCREENSHOT'])
        page.locator('#query').fill('Bayes');page.locator('#find').click()
        wait(page,"document.querySelector('#matches').textContent.endsWith('/3')")
        page.locator('#findNext').click()
        wait(page,"document.querySelector('#matches').textContent.startsWith('2/')")
        print('PASS search',flush=True)
        page.locator('#plus').click();wait(page,"document.querySelector('#zoom').textContent==='120%' && !document.querySelector('#minus').disabled")
        page.locator('#minus').click();wait(page,"document.querySelector('#zoom').textContent==='100%' && !document.querySelector('#plus').disabled")
        print('PASS zoom',flush=True)
        page.locator('#pageNumber').fill('1');page.locator('#pageNumber').press('Enter');page.locator('#pageNumber').press('Tab')
        wait(page,"document.querySelector('#pageNumber').value==='1' && !document.querySelector('#highlight').disabled")
        page.evaluate("""() => {let s=getSelection();let n=document.querySelector('#textLayer span');let r=document.createRange();r.selectNodeContents(n);s.removeAllRanges();s.addRange(r)}""")
        page.locator('#highlight').click()
        wait(page,"document.querySelector('#status').textContent.includes('Modifica effettuata') && !document.querySelector('#undo').disabled")
        print('PASS highlight',flush=True)
        page.evaluate("""() => {let s=getSelection();let n=document.querySelector('#textLayer span');let r=document.createRange();r.selectNodeContents(n);s.removeAllRanges();s.addRange(r)}""")
        page.locator('#underline').click()
        wait(page,"!document.querySelector('#undo').disabled")
        page.locator('#comment').click();box=page.locator('#overlay').bounding_box();page.mouse.click(box['x']+160,box['y']+190)
        page.locator('#entryValue').fill('Nota di prova');page.locator('#applyEntry').click()
        page.get_by_text('Nota di prova',exact=True).wait_for()
        print('PASS underline/comment',flush=True)
        page.locator('#form').click();page.get_by_label('Nome',exact=True).fill('Tommaso');page.get_by_label('Consenso',exact=True).check();page.locator('#applyForm').click()
        wait(page,"!document.querySelector('#form').disabled")
        print('PASS AcroForm',flush=True)
        page.locator('#text').click();box=page.locator('#overlay').bounding_box();page.mouse.click(box['x']+135,box['y']+230)
        page.locator('#entryValue').fill('Testo libero');page.locator('#applyEntry').click()
        wait(page,"!document.querySelector('#text').disabled")
        page.locator('#draw').click();box=page.locator('#sigcanvas').bounding_box();page.mouse.move(box['x']+50,box['y']+40);page.mouse.down();page.mouse.move(box['x']+130,box['y']+70,steps=6);page.mouse.move(box['x']+180,box['y']+25,steps=6);page.mouse.up()
        page.locator('#rememberDraw').check();page.locator('#acceptSig').click();assert page.evaluate("!!localStorage.getItem('pdf-studio-signature-v1')")
        box=page.locator('#overlay').bounding_box();page.mouse.move(box['x']+100,box['y']+270);page.mouse.down();page.mouse.move(box['x']+250,box['y']+320,steps=5);page.mouse.up()
        wait(page,"!document.querySelector('#undo').disabled")
        print('PASS free text and drawn signature',flush=True)
        page.locator('#rotate').click();wait(page,"!document.querySelector('#rotate').disabled")
        page.locator('#right').click();wait(page,"document.querySelector('#pageNumber').value==='2' && !document.querySelector('#undo').disabled")
        page.locator('#undo').click();wait(page,"document.querySelector('#pageNumber').value==='1' && !document.querySelector('#redo').disabled")
        page.locator('#redo').click();wait(page,"document.querySelector('#pageNumber').value==='2' && !document.querySelector('#undo').disabled")
        print('PASS rotate/reorder/undo/redo',flush=True)
        with page.expect_download() as evt:page.locator('#save').click()
        output=Path(work)/'edited.pdf';evt.value.save_as(output)
        pdf=PdfReader(output);assert len(pdf.pages)==3;assert pdf.pages[1].rotation==90
        fields=pdf.get_fields();assert fields['Nome']['/V']=='Tommaso';assert fields['Consenso']['/V']=='/Yes'
        annots=[a.get_object() for a in pdf.pages[1]['/Annots']]
        kinds=[str(a['/Subtype']) for a in annots];assert '/Highlight' in kinds and '/Underline' in kinds and '/Text' in kinds,kinds
        assert 'Testo libero' in pdf.pages[1].extract_text()
        assert any(a.get('/Contents')=='Nota di prova' for a in annots)
        assert '/XObject' in pdf.pages[1]['/Resources']
        print('PASS saved standard PDF (independent pypdf readback)',flush=True)
        page.locator('#extract').click();page.locator('#range').fill('1,3')
        with page.expect_download() as evt: page.locator('#applyExtract').click()
        ext=Path(work)/'extract.pdf';evt.value.save_as(ext);assert len(PdfReader(ext).pages)==2
        page.locator('#blank').click();wait(page,"document.querySelector('#num').textContent === '/ 4' && !document.querySelector('#remove').disabled")
        page.locator('#remove').click();wait(page,"document.querySelector('#num').textContent === '/ 3' && !document.querySelector('#merge').disabled")
        # append PDF, including flattened AcroForm in imported copy
        with page.expect_file_chooser() as fc:page.locator('#merge').click()
        fc.value.set_files(str(src));wait(page,"document.querySelector('#num').textContent === '/ 6' && !document.querySelector('#save').disabled")
        print('PASS extract / insert blank / delete / merge',flush=True)
        with page.expect_file_chooser() as fc:page.locator('#insert').click()
        fc.value.set_files(str(src));wait(page,"document.querySelector('#num').textContent === '/ 9' && !document.querySelector('#save').disabled")
        print('PASS insert PDF in document',flush=True)
        from PIL import Image,ImageDraw
        sig=Path(work)/'signature.jpg';im=Image.new('RGB',(140,60),'white');ImageDraw.Draw(im).line((10,20,50,45,100,10),fill='black',width=3);im.save(sig)
        page.locator('#sigfile').set_input_files(str(sig));wait(page,"document.querySelector('#sign').classList.contains('is-active') && !document.querySelector('#sign').disabled")
        assert page.evaluate("!!localStorage.getItem('pdf-studio-signature-v1')")
        print('PASS import JPEG signature and persistence',flush=True)
        wait(page,"document.querySelector('#offline').textContent==='Risorse offline pronte'",timeout=90000)
        context.set_offline(True)
        page.reload();page.locator('#file').set_input_files(str(src));wait(page,"document.querySelector('#num').textContent === '/ 3' && !document.querySelector('#save').disabled")
        assert 'Ciao Bayes' in page.locator('#textLayer').inner_text()
        assert page.evaluate("!!localStorage.getItem('pdf-studio-signature-v1')")
        print('PASS cold reload offline and remembered signature',flush=True)
        print('PAGE ERRORS:',errors,flush=True)
        assert not errors,errors
        browser.close()
    server.shutdown()
