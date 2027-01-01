"""What a person does outside the page: answering Windows' own file windows, closing windows, taking pictures."""
import re, sys, time
from pywinauto import Desktop, keyboard
from PIL import ImageGrab



def ours(owner):
    """Windows opens windows of its own accord now and then; only the editor's are to be typed into."""
    return bool(owner) and ('Folio' in owner.window_text() or '文匣' in owner.window_text())


what, *rest = sys.argv[1:]
if what == 'shot':
    ImageGrab.grab().save(rest[0])
elif what == 'dialog':  # dialog <picture> <path>, or no path to cancel
    for _ in range(50):
        found = [w for w in Desktop(backend='win32').windows(class_name='#32770', visible_only=True) if ours(w.owner())]
        if found: break
        time.sleep(.2)
    else: sys.exit('no file window came up')
    box = found[0]
    time.sleep(1)
    ImageGrab.grab().save(rest[0])
    print(box.window_text())
    box.set_focus()
    # The name is selected and waiting to be typed over, as it is for a person.
    if len(rest) > 1:
        keyboard.send_keys(re.sub(r'[~+^%(){}]', r'{\g<0>}', rest[1]), with_spaces=True, pause=.01)
        time.sleep(.3)
        keyboard.send_keys('{ENTER}')
    else:
        keyboard.send_keys('{ESC}')
elif what == 'close':  # the window whose title has this in it
    w = [w for w in Desktop(backend='win32').windows(visible_only=True) if rest[0] in w.window_text() and w.class_name() != 'CabinetWClass']
    print([x.window_text() for x in w])
    w[0].post_message(0x10)  # WM_CLOSE, without waiting: the page may have a question first
elif what == 'titles':
    print('\n'.join(w.window_text() for w in Desktop(backend='win32').windows(visible_only=True) if w.window_text()))
