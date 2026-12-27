"""Register unmodified crops using local descriptors. Return locations, never a verdict."""
import cv2 as cv
import numpy as np
from itertools import combinations
import hashlib,base64,math
from PIL import Image
from collections import Counter
from dataclasses import dataclass

@dataclass
class Patch:
    ref:dict
    img:np.ndarray
    points:np.ndarray
    desc:np.ndarray|None
    scale:float
    digest:str

def regions(a):
    h,w=a.shape[:2]
    hsv=cv.cvtColor(a,cv.COLOR_BGR2HSV)
    g=cv.cvtColor(a,cv.COLOR_BGR2GRAY)
    masks=[(hsv[:,:,1]>41)&(hsv[:,:,2]>20)&(g<245),g<222]
    boxes=[]
    for mask in masks:
        stats=cv.connectedComponentsWithStats(np.uint8(mask))[2][1:]
        for x,y,u,v,n in stats:
            x,y,u,v,n=map(int,(x,y,u,v,n))
            if min(u,v)<26 or u*v<1150 or n<.80*u*v or u*v>.90*h*w or max(u/v,v/u)>6:continue
            if any(max(0,min(x+u,X+U)-max(x,X))*max(0,min(y+v,Y+V)-max(y,Y))>.5*min(u*v,U*V)
                   for X,Y,U,V in boxes):continue
            boxes.append((x,y,u,v))
            if len(boxes)>=49:break
        if len(boxes)>=49:break
    return sorted(boxes,key=lambda b:(b[1],b[0]))

def make(a,rect,name,whole=False):
    x,y,w,h=rect;edge=0 if whole else 2
    raw=a[y+edge:y+h-edge,x+edge:x+w-edge]
    gray=cv.cvtColor(raw,cv.COLOR_BGR2GRAY)
    if gray.std()<3:return
    scale=min(1.,(960 if whole else 490)/max(w,h))
    if min(w,h)<75 and max(w,h)<400:scale=2.
    g=cv.resize(gray,None,fx=scale,fy=scale,interpolation=cv.INTER_CUBIC if scale>1 else cv.INTER_AREA)
    g=cv.createCLAHE(3,(5,3)).apply(g)
    kp,desc=cv.SIFT_create(nfeatures=800 if whole else 500,contrastThreshold=.008).detectAndCompute(g,None)
    points=(np.float32([k.pt for k in kp]).reshape(-1,2)+.5)/scale-.5
    ref=dict(file=name,xywh=[x+edge,y+edge,w-edge*2,h-edge*2],mode='全图' if whole else '子图')
    return Patch(ref,raw,points,desc,scale,hashlib.sha256(raw.tobytes()).hexdigest())

def reg(a,b):
    if a.digest==b.digest and a.img.shape==b.img.shape:
        return dict(exact=True,points=[],matrix=[[1,0,0],[0,1,0]],inliers=0,angle=0,scale=1)
    if a.desc is None or b.desc is None or min(len(a.desc),len(b.desc))<7:return
    m=cv.BFMatcher().knnMatch(a.desc,b.desc,k=2)
    pairs=[(x.queryIdx,x.trainIdx) for x,y in m if x.distance<.78*y.distance]
    if len(pairs)<7:return
    ii,jj=zip(*pairs);p=a.points[list(ii)];q=b.points[list(jj)]
    M,I=cv.estimateAffinePartial2D(p,q,ransacReprojThreshold=2.5/b.scale)
    if M is None:return
    scale=math.hypot(M[0,0],M[1,0])
    if not .34<scale<3.:return
    p=p[I.ravel()>0];q=q[I.ravel()>0]
    pts=[];src=set();dst=set()
    for u,v in zip(p,q):
        i,j=tuple(np.round(u)),tuple(np.round(v))
        if i in src or j in dst:continue
        src.add(i);dst.add(j);pts.append([u.tolist(),v.tolist()])
    if len(pts)<(11 if a.ref['mode']=='全图' else 6):return
    for points,patch in [(p,a),(q,b)]:
        hull=cv.convexHull(points)
        if cv.contourArea(hull)<max(40,.01*patch.img.shape[0]*patch.img.shape[1]):return
        x,y,w,h=cv.boundingRect(hull)
        box=patch.img[max(0,y):y+h,max(0,x):x+w]
        if not box.size:return
        grey=cv.cvtColor(box,cv.COLOR_BGR2GRAY)
        if np.mean((grey>12)&(grey<244))<.30:return
    return dict(exact=False,inliers=len(pts),points=pts,angle=round(math.degrees(math.atan2(M[1,0],M[0,0])),2),
                scale=round(scale,5),matrix=M.tolist())

def background(img):
    h,w=img.shape[:2]
    small=cv.resize(img,(min(w,200),min(h,200)),interpolation=cv.INTER_AREA)
    buckets=(small//16).astype('int32')@[1,16,256]
    return round(float(np.bincount(buckets.ravel()).max()/buckets.size),3)

def checks(paths,add):
    cv.setNumThreads(2);cv.setRNGSeed(42)
    parts=[];full=[];n=0
    info=dict(images=0,patches=0,pairs=0,limits=[],sizes={},candidates=0)
    for f in paths:
        try:
            with Image.open(f) as im:
                if im.width*im.height>16000000 or f.stat().st_size>35_000_000:raise ValueError('图片超过像素或文件上限')
                if getattr(im,'n_frames',1)>1:info['limits'].append(f.name+' 仅首帧')
                a=cv.cvtColor(np.array(im.convert('RGB')),cv.COLOR_RGB2BGR)
            h,w=a.shape[:2];info['sizes'][f.name]=[w,h];info['images']+=1
            boxes=regions(a)
            if len(boxes)>48:info['limits'].append(f.name+' 只取前 48 个子图')
            for rect in boxes[:48]:
                patch=make(a,rect,f.name)
                if patch:parts.append(patch)
            whole=make(a,(0,0,w,h),f.name,True)
            if whole:full.append(whole)
            if not boxes:info['limits'].append(f.name+' 未分出子图，仅可跨整图比对')
            if sum(w*h for w,h in info['sizes'].values())>44000000:
                if f!=paths[-1]:info['limits'].append('累计解码预算已满，余图未查')
                break
        except Exception as e:info['limits'].append(f.name+' '+str(e)[:130])
    info['patches']=len(parts)
    def pairs():
        yield from combinations(full,2)
        for inside in [True,False]:
            for a,b in combinations(parts,2):
                if (a.ref['file']==b.ref['file'])==inside:yield a,b
    for a,b in pairs():
        if n>=6000 or info['candidates']>=50:
            info['limits'].append('达到图像比较或命中预算，后续图对未查');break
        n+=1
        try:r=reg(a,b)
        except cv.error as exc:info['limits'].append(str(exc)[:120]);continue
        if not r:continue
        info['candidates']+=1
        fact='解码后 RGB 逐像素一致' if r['exact'] else f"{r['inliers']} 个去重特征点支持同一变换，转角 {r['angle']}°，倍率 {r['scale']}"
        r['dominant_bins']=[background(x.img) for x in (a,b)]
        rank=4 if r['exact'] or r['inliers']>=12 else 3
        if not r['exact'] and (min(r['dominant_bins'])>.36 or min(*a.img.shape[:2],*b.img.shape[:2])<25):
            rank=2;fact+='。大块同色背景或窄条，降序保留'
        add(dict(kind='图片对齐',rank=rank,fact=fact,
            refs=[a.ref,b.ref],detail=r,check='先查共享对照、原图与局部放大、同一视场多通道、示意图和标尺。核对原图标签与更正版本。'))
    info['pairs']=n
    return info

def preview(path,box):
    with Image.open(path) as im:
        x,y,w,h=box
        im=im.convert('RGB').crop((x,y,x+w,y+h))
        im.thumbnail((640,460))
        a=cv.cvtColor(np.asarray(im),cv.COLOR_RGB2BGR)
    return 'data:image/png;base64,'+base64.b64encode(cv.imencode('.png',a)[1]).decode()
