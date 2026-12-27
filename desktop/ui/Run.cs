using System;
using System.IO;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using System.Text;
using D=System.Collections.Generic.Dictionary<string,object>;
using P=System.IO.Path;
namespace PaperLens{
public partial class Lens{
    Process proc;IntPtr job;
    bool busy,cancelled;string jobType,output,lastError="",message="";
    int percent;
    TextBlock liveText,progressNumber;Border bar;Grid progressRow;
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]static extern IntPtr CreateJobObject(IntPtr opts,string name);
    [DllImport("kernel32.dll")]static extern bool AssignProcessToJobObject(IntPtr h,IntPtr process);
    [DllImport("kernel32.dll")]static extern bool TerminateJobObject(IntPtr h,uint code);
    [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr h);
    void StopAsk(bool quit){
        Warn(quit?"停止任务并退出？":"停止本次复核？","未完成的材料可能留在本地。已发送的模型请求仍有可能计费。",()=>{
            if(busy&&proc!=null){
                cancelled=true;
                try{if(job==IntPtr.Zero||!TerminateJobObject(job,1))proc.Kill();}catch{}
            }
            if(quit){closing=true;Close();}
        },quit?"退出":"停止复核");
    }
    void Run(string source){
        if(busy){Nav("home");return;}
        if(!Store.Ready){Warn("缺少运行组件","请完整解压 Windows 便携包，保留程序旁的全部文件夹。");return;}
        bool demo=source=="demo";
        if(!demo&&WithKey(provider)&&key==""&&!(provider>=4&&Uri.IsWellFormedUriString(url,UriKind.Absolute)&&new Uri(url).IsLoopback)){Settings(false,provider,"请重新填写 Key，或选择本地复核。");return;}
        jobType=source;output=P.Combine(Store.DefaultFolder,DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N").Substring(0,6));
        lastError="";message="正在准备材料";percent=0;cancelled=false;
        var payload=new {source=source,journal=journal==0?"all":journals[journal],text=source=="doi"||source=="search"?input:"",paths=source=="local"?pathsIn:new string[0],
            limit=limits[amount],@out=output,provider=demo?"none":protocols[provider],@base=demo?"":url,key=demo?"":key,model=demo?"":model,
            codex=provider==3&&!demo?codex:"",images=sendImages&&!demo,top=5};
        var text=Store.ToJson(payload);
        var info=new ProcessStartInfo(Store.Worker,"-X utf8 -B \""+Store.Engine+"\""){CreateNoWindow=true,UseShellExecute=false,
            RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8,WorkingDirectory=Store.Root};
        foreach(string name in new[]{"PYTHONHOME","PYTHONPATH","PAPER_AUDIT_KEY","PAPER_AUDIT_BASE_URL","PAPER_AUDIT_MODEL"})info.EnvironmentVariables.Remove(name);
        busy=true;Nav("home");SavePrefs();
        var p=proc=new Process{StartInfo=info};
        p.OutputDataReceived+=(sender,e)=>{
            if(e.Data==null||!e.Data.StartsWith("@"))return;
            try{
                var v=Store.Parse<D>(e.Data.Substring(1));
                Dispatcher.BeginInvoke(new Action(()=>{
                    if(!busy||p!=proc)return;
                    if(v.ContainsKey("error")){lastError=v.S("error");return;}
                    percent=Math.Min(100,Math.Max(0,v.Num("percent")));message=v.S("text");Update();
                }));
            }catch(ArgumentException){}
        };
        p.ErrorDataReceived+=(s,e)=>{};
        try{
            p.Start();job=CreateJobObject(IntPtr.Zero,null);
            if(job!=IntPtr.Zero&&!AssignProcessToJobObject(job,p.Handle)){CloseHandle(job);job=IntPtr.Zero;}
            p.BeginOutputReadLine();p.BeginErrorReadLine();
            Task.Run(()=>{
                int result=-1;
                try{var data=Encoding.UTF8.GetBytes(text);p.StandardInput.BaseStream.Write(data,0,data.Length);p.StandardInput.Close();p.WaitForExit();result=p.ExitCode;}
                catch{try{p.Kill();}catch{}}
                Dispatcher.BeginInvoke(new Action(()=>Complete(result)));
            });
        }catch(Exception ex){lastError=ex.Message;Complete(-1);}
    }
    void Complete(int code){
        busy=false;
        if(job!=IntPtr.Zero){CloseHandle(job);job=IntPtr.Zero;}
        if(proc!=null)proc.Dispose();proc=null;
        if(closing)return;
        ReadHistory();Nav("home");
        if(cancelled){Toast("已停止任务");return;}
        if(code!=0){
            string why=lastError==""?"请确认已完整解压，以及报告目录可写。错误代码 "+code:lastError;
            if(key.Length>0)why=why.Replace(key,"***");
            if(jobType=="test")Settings(false,provider,"连接失败。"+why);
            else Warn("未能完成复核",why);
            return;
        }
        if(jobType=="test"){Toast("连接成功，已收到可解析的示例结果");return;}
        if(!File.Exists(P.Combine(output,"result.json"))){Warn("没有找到报告","请检查输出目录。",()=>OpenFile(output),"查看目录");return;}
        Open(output);
    }
    void Update(){
        if(page!="home"||!busy||liveText==null)return;
        progressNumber.Text=percent+"%";liveText.Text=message;liveText.ToolTip=message;
        bar.Width=Math.Max(1,progressRow.ActualWidth*percent/100d);
    }
    FrameworkElement Progress(){
        string title=jobType=="test"?"正在测试连接":jobType=="demo"?"试跑示例":jobType=="search"?"正在检索"+(journal==0?"公开论文":" "+journals[journal]):"正在复核材料";
        var v=V(Middle(Mark(64,Ink)),Space(Center(title,27,Ink,true),0,21,0,32));v.MaxWidth=536;v.Margin=M(30,0,30,60);v.VerticalAlignment=VerticalAlignment.Center;
        liveText=T(message,14,Soft);progressNumber=T(percent+"%",14,Ink,true);
        progressRow=new Grid{Height=5};Add(progressRow,Box(null,Tile,3));bar=Add(progressRow,Box(null,Accent,3));bar.HorizontalAlignment=HorizontalAlignment.Left;
        progressRow.SizeChanged+=(s,e)=>Update();v.Children.Add(Pair(Space(liveText,0,0,15),progressNumber));v.Children.Add(Space(progressRow,0,14,0,37));
        v.Children.Add(Middle(Btn("停止",()=>StopAsk(false),"x",2,38)));
        return v;
    }
}
}
