// Optical surface adapter for the R&E controls.
// Retains the ADK renderer's RGB refraction, rim reflections and caustics
// from cast_standby/adk-liquid-glass.js at 642134f. The core is unmodified.
(() => {
    'use strict';
    const core = window.ADKLiquidGlassCore;
    if (!core || !window.ResizeObserver || !window.CSS) return;
    const NS = 'http://www.w3.org/2000/svg';
    const filters = new Map(), opticalImages = new Map();
    const prefs = core.preferences({transparency:54, distortion:39, dispersion:52});
    const reduced = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
    const noMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const supportsOptics = /Chrome\//.test(navigator.userAgent) && CSS.supports('backdrop-filter','url("#adk-lg-probe")');
    let sequence=0, defs, svg, mapsBuilt=0;
    const limitReflections=false;

    const attr=(node,name,value)=>{if(node.getAttribute(name)!==String(value))node.setAttribute(name,String(value));};
    function svgNode(tag,values={}){const node=document.createElementNS(NS,tag);for(const [key,value]of Object.entries(values))node.setAttribute(key,value);return node;}
    function definitions(){if(defs)return;svg=svgNode('svg',{'aria-hidden':'true',focusable:'false',class:'adk-lg-definitions'});defs=svgNode('defs');svg.append(defs);document.body.append(svg);}
    function tuneFilter(entry,scale,dispersion=entry.dispersion||1,response=0){
        const glass=entry.glyph&&prefs.clockGlass||prefs;
        const index=entry.water?core.waterIndex(550):1.333+.187*glass.distortion/100+.30*response,level=Number.isFinite(glass.dispersion)?glass.dispersion:50;
        const reflect=!!scale&&!!entry.rim&&!(entry.adaptive&&limitReflections);
        if(entry.scale===scale&&entry.index===index&&entry.dispersion===dispersion&&entry.dispersionLevel===level&&entry.reflect===reflect)return;
        const spectrum=core.spectralRefraction(scale,index,entry.water),centre=spectrum.scales[1],scales=spectrum.scales.map(value=>centre+(value-centre)*dispersion*level/50);
        // Clock and notification lenses keep wavelength samples at small sizes.
        // Other surfaces coalesce subpixel dispersion to reduce work.
        const chromatic=entry.glyph||dispersion>1?scales[2]>scales[0]:(entry.water||entry.area>4096)&&(scales[2]-scales[0])*.44>=(entry.water?1.5:.25);
        if(chromatic&&!entry.channels){
            const red=svgNode('feDisplacementMap',{in:'SourceGraphic',in2:'normal',xChannelSelector:'R',yChannelSelector:'G',result:'red'}),blue=svgNode('feDisplacementMap',{in:'SourceGraphic',in2:'normal',xChannelSelector:'R',yChannelSelector:'G',result:'blue'});
            const matrices=['1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0','0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0','0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0'];
            entry.red=red;entry.blue=blue;entry.channels=[red,blue,...['red','green','blue'].map((channel,i)=>svgNode('feColorMatrix',{in:channel,type:'matrix',values:matrices[i],result:'channel-'+i})),svgNode('feComposite',{in:'channel-0',in2:'channel-1',operator:'arithmetic',k2:1,k3:1,result:'red-green'}),svgNode('feComposite',{in:'red-green',in2:'channel-2',operator:'arithmetic',k2:1,k3:1})];
        }
        const channelsChanged=chromatic!==entry.chromatic;
        if(channelsChanged){if(chromatic)entry.filter.append(...entry.channels);else entry.channels?.forEach(node=>node.remove());entry.chromatic=chromatic;entry.bends=chromatic?[entry.red,entry.bend,entry.blue]:[entry.bend];}
        if(entry.rim){
            const {nodes,mask,over,band}=entry.rim;
            if(!reflect){if(entry.reflect)nodes.forEach(node=>node.remove());}
            else{
                if(chromatic)attr(entry.channels.at(-1),'result','transmitted');
                attr(over,'in2',chromatic?'transmitted':'green');
                const opacity=(.68*Math.min(1,scale/(band*1.25))).toFixed(3);
                attr(mask,'values','0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 '+opacity+' 0 0');
                if(channelsChanged||!entry.reflect)entry.filter.append(...nodes);
            }
        }
        entry.reflect=reflect;
        const values=chromatic?scales:[scales[1]];
        entry.bends.forEach((bend,i)=>attr(bend,'scale',values[i].toFixed(4)));entry.scale=scale;entry.index=index;entry.dispersion=dispersion;entry.dispersionLevel=level;
    }
    function rimFilter(w,h,{image,band}){
        const mask=svgNode('feColorMatrix',{in:'rim-map',type:'matrix',result:'rim-mask'});
        const over=svgNode('feComposite',{in:'rim-light',operator:'over'});
        const nodes=[
            svgNode('feImage',{x:0,y:0,width:w,height:h,preserveAspectRatio:'none',href:image,result:'rim-map'}),
            mask,
            svgNode('feDisplacementMap',{in:'SourceGraphic',in2:'rim-map',scale:4*band,xChannelSelector:'R',yChannelSelector:'G',result:'reflected'}),
            svgNode('feGaussianBlur',{in:'SourceGraphic',stdDeviation:Math.min(7,band*.46),edgeMode:'duplicate',result:'nearby'}),
            svgNode('feColorMatrix',{in:'nearby',type:'saturate',values:2.1,result:'spill'}),
            svgNode('feComposite',{in:'reflected',in2:'spill',operator:'arithmetic',k2:.7,k3:.3,result:'rim-color'}),
            svgNode('feComposite',{in:'rim-color',in2:'rim-mask',operator:'in',result:'rim-light'}),
            over
        ];
        return {nodes,mask,over,band};
    }
    function makeFilter(key,w,h,image,scale,dispersion=key.startsWith('clock-')?12:1,rim=null){
        definitions();let entry=filters.get(key);
        if(!entry){
            const id='adk-lg-'+(++sequence),filter=svgNode('filter',{id,x:'0%',y:'0%',width:'100%',height:'100%','color-interpolation-filters':'sRGB',filterUnits:'objectBoundingBox',primitiveUnits:'userSpaceOnUse'});
            const smooth=!key.startsWith('clock-')&&!key.startsWith('window-drop:');
            const source=svgNode('feImage',{x:0,y:0,width:w,height:h,preserveAspectRatio:'none',href:image,result:smooth?'normal-source':'normal'}),bend=svgNode('feDisplacementMap',{in:'SourceGraphic',in2:'normal',scale,xChannelSelector:'R',yChannelSelector:'G',result:'green'});
            // Reconstruct the small geometry texture before RGB ray sampling;
            // this smooths amplified texel steps without blurring the scene.
            if(smooth)filter.append(source,svgNode('feGaussianBlur',{in:'normal-source',stdDeviation:Math.max(.6,Math.min(3,Math.max(w,h)/192*.65)),edgeMode:'duplicate',result:'normal'}),bend);else filter.append(source,bend);
            defs.append(filter);entry={id,filter,source,bend,bends:[bend],area:w*h,glyph:key.startsWith('clock-'),water:key.startsWith('window-drop:'),chromatic:false,width:w,height:h,image,adaptive:key.startsWith('bezel:'),rim:rim?rimFilter(w,h,rim):null};filters.set(key,entry);
        }else{
            if(entry.width!==w){attr(entry.source,'width',w);entry.width=w;}
            if(entry.height!==h){attr(entry.source,'height',h);entry.height=h;}
            if(entry.image!==image){attr(entry.source,'href',image);entry.image=image;}
        }
        tuneFilter(entry,scale,dispersion);
        return entry;
    }
    function normalImage(w,h,radius,bezel=false){
        const key=[w,h,radius,bezel].join(':');if(opticalImages.has(key)){const cached=opticalImages.get(key);opticalImages.delete(key);opticalImages.set(key,cached);return cached;}
        const data=bezel==='water'?core.dropletDisplacement(w,h):bezel?core.bezelDisplacement(w,h,radius):core.displacement(w,h,radius),canvas=document.createElement('canvas');canvas.width=data.width;canvas.height=data.height;
        const ctx=canvas.getContext('2d');ctx.putImageData(new ImageData(data.data,data.width,data.height),0,0);const normal=canvas.toDataURL();let caustic=null;
        if(data.caustic){ctx.putImageData(new ImageData(data.caustic,data.width,data.height),0,0);caustic=canvas.toDataURL();}
        let rim=null;
        if(data.rim){ctx.putImageData(new ImageData(data.rim.data,data.width,data.height),0,0);rim={band:data.rim.band,image:canvas.toDataURL()};}
        canvas.width=canvas.height=0;mapsBuilt++;const result={normal,caustic,rim};opticalImages.set(key,result);if(opticalImages.size>16)opticalImages.delete(opticalImages.keys().next().value);return result;
    }

    const controls = [...document.querySelectorAll('.glass, .mode, .download')];
    const emit = (el, name, value) => el.style.setProperty('--lg-' + name, value);
    const states = new WeakMap();
    // Share shape textures, never the animated optical index. Only the button's
    // backdrop bends. The label and the hit target remain in their original box.
    function renderResponse(el) {
        const {entry, power} = states.get(el);
        emit(el, 'energy', power.toFixed(3));
        if (entry) tuneFilter(entry,entry.scale,entry.dispersion,power);
        else if (!reduced.matches) emit(el,'optics','blur('+(12-power*4).toFixed(2)+'px) saturate(1.25)');
    }
    function respond(el) {
        const state = states.get(el);
        const focus = el.matches(':focus-visible') || el.querySelector(':focus-visible');
        const target = state.down ? 1.76 : (state.over || focus ? 1 : 0);
        if (state.target === target) return;
        state.target = target;
        cancelAnimationFrame(state.frame);
        if (reduced.matches || noMotion.matches) {
            state.power = target;
            renderResponse(el);
            return;
        }
        const start = performance.now(), from = state.power, duration = state.down ? 95 : target ? 205 : 265;
        const tick = now => {
            const t = Math.min(1,Math.max(0,(now-start)/duration));
            state.power = from + (target-from)*(1-(1-t)**3);
            renderResponse(el);
            if (t<1) state.frame=requestAnimationFrame(tick);
        };
        state.frame=requestAnimationFrame(tick);
    }

    function light(el, x, y) {
        const result = core.lightAt({x:0,y:0,width:1,height:1},{x,y,depth:.45,strength:1});
        emit(el, 'angle', result.angle.toFixed(1)+'deg');
        emit(el, 'x', result.rimX.toFixed(2)+'%');
        emit(el, 'y', result.rimY.toFixed(2)+'%');
    }

    function paint() {
        queued = false;
        const used = new Set();
        // Read all geometry before touching the SVG filters or inline styles.
        const dimensions = controls.map(el => [el,el.offsetWidth,el.offsetHeight]);
        const start = performance.now();
        let built = false;
        for (const [el,w,h] of dimensions) {
            const state = states.get(el);
            state.entry = null;
            if (!w || !h || reduced.matches) {
                el.style.removeProperty('--lg-optics');
                el.style.removeProperty('--lg-caustic-mask');
                continue;
            }
            const material = core.clearMaterial(prefs, 'pill');
            emit(el, 'cover', material.cover.toFixed(3));
            const radius = Math.min(w,h)/2;
            const key = 'bezel:'+state.id+':'+w+':'+h+':'+radius;
            let optics = 'blur(12px) saturate(1.25)';
            if (supportsOptics) {
                let entry = filters.get(key);
                if (!entry) {
                    // Keep the CSS glass until the next frame if generating
                    // displacement maps has already used this frame's budget.
                    if (built && performance.now()-start > 6) { schedule(); continue; }
                    const maps = normalImage(w,h,radius,true);
                    entry = makeFilter(key,w,h,maps.normal,Math.min(material.scale, radius*1.25),1.5,maps.rim);
                    entry.caustic = maps.caustic;
                    built = true;
                }
                used.add(key);
                state.entry = entry;
                tuneFilter(entry,entry.scale,entry.dispersion,state.power);
                if (entry.caustic) emit(el,'caustic-mask','url("'+entry.caustic+'")');
                optics = 'url("#'+entry.id+'") blur('+material.blur+'px) saturate(1.22)';
            }
            emit(el, 'optics', optics);
        }
        for (const [key,entry] of filters) {
            if (!used.has(key)) { entry.filter.remove(); filters.delete(key); }
        }
    }

    let queued = false;
    function schedule() {
        if (!queued) { queued=true; requestAnimationFrame(paint); }
    }
    const sizes = new ResizeObserver(schedule);
    for (const [id,el] of controls.entries()) {
        const state = {id,entry:null,over:false,down:false,power:0,target:0,frame:0};
        states.set(el,state);
        light(el,-.28,-.62);
        el.addEventListener('pointerenter',e => {state.over=e.pointerType!=='touch'; respond(el);});
        el.addEventListener('pointerdown',() => {state.down=true; respond(el);});
        el.addEventListener('pointerup',() => {state.down=false; respond(el);});
        el.addEventListener('pointercancel',() => {state.over=state.down=false; respond(el);});
        el.addEventListener('focusin',()=>respond(el));
        el.addEventListener('focusout',()=>requestAnimationFrame(()=>respond(el)));
        el.addEventListener('pointermove', event => {
            if (noMotion.matches || reduced.matches || event.pointerType !== 'mouse') return;
            const box = el.getBoundingClientRect();
            light(el, (event.clientX-box.left)/box.width-.5, (event.clientY-box.top)/box.height-.5);
        });
        el.addEventListener('pointerleave', () => {
            state.over=state.down=false;
            respond(el);
            light(el,-.28,-.62);
        });
    }
    reduced.addEventListener('change',schedule);
    // The initial ResizeObserver notification also draws the first frame.
    // Wait for final label widths to avoid rebuilding the same lenses twice.
    document.fonts.ready.then(() => controls.forEach(el => sizes.observe(el)));
})();

