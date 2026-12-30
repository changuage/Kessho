/** For asynchronous preset actions outside a React tree. Native dialog provides
 * modal focus, Escape and focus restoration even over a second sheet. */
export function studioPrompt(label:string,initial?:string,action='Save copy',versionName?:string,notice=false):Promise<string|null>{
  if (typeof document === 'undefined' || !document.createElement) {
    console.warn(label);
    return Promise.resolve(null);
  }
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.className='studio-dialog studio-save-sheet';
    dialog.setAttribute('aria-label',label);
    const form=document.createElement('form');
    form.method='dialog';
    const title=document.createElement('strong');
    title.textContent=label;
    title.style.whiteSpace='pre-line';
    title.style.overflowWrap='anywhere';
    form.append(title);
    let input:HTMLInputElement|undefined;
    if(initial!==undefined){
      input=document.createElement('input');
      input.value=initial;
      input.autofocus=true;
      input.required=true;
      input.setAttribute('aria-label','Preset name');
      form.append(input);
    }
    const actions=document.createElement('div');
    actions.className='studio-library-top';
    const button=(text:string,fn?:()=>void)=>{
      const b=document.createElement('button');
      b.type=fn?'button':'submit';
      if(fn)b.onclick=fn;
      b.textContent=text;
      actions.append(b);
    };
    if(!notice)button('Cancel',()=>dialog.close());
    if(versionName)button('New version',()=>dialog.close(versionName));
    button(action);
    dialog.onclick=event=>{
      if(event.target!==dialog)return;
      const r=dialog.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();
    };
    form.onsubmit=e=>{
      e.preventDefault();
      const result=input?input.value.trim():'yes';
      if(result)dialog.close(result);
    };
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue||null);};
    form.append(actions);
    dialog.append(form);
    const host=document.querySelector('.studio-launch')??document.querySelector('#root')??document.body;
    host.append(dialog);
    dialog.showModal();
    input?.select();
  });
}

export function studioNotice(message:string) {
  void studioPrompt(message,undefined,'Close',undefined,true);
}
export async function studioConfirm(message:string, action='Delete') {
  return (await studioPrompt(message,undefined,action)) === 'yes';
}
