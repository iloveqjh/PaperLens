using System;
using System.Text;
using System.IO;
using System.Windows;
using System.Security.Cryptography;
using System.Windows.Controls;
using System.Windows.Automation;
using System.Linq;
using D=System.Collections.Generic.Dictionary<string,object>;
using P=System.IO.Path;
namespace PaperLens {
public partial class Lens{
    readonly string installed=Store.Codex();
    string[] vendors={"本地复核","DeepSeek","OpenAI","Codex CLI","兼容 Chat Completions","兼容 Responses"};
    string[] protocols={"none","chat","responses","codex","chat","responses"};
    string[] bases={"","https://api.deepseek.com","https://api.openai.com/v1","","",""};
    string[] defaults={"","deepseek-flash","gpt-5.4-mini","","",""};
    int provider=0;string key="",model="",url="",codex="",loadNotice="";
    bool keep=false,sendImages=false;
    bool WithKey(int n){return n>0&&n!=3;}
    string ProviderLabel{get{return provider>=4?"自定义模型":vendors[provider];}}
    static byte[] Bind(int p,string server){return Encoding.UTF8.GetBytes("PaperLens-2|"+p+"|"+server);}
    void SavePrefs(){
        try{
            string locked="";
            if(keep&&WithKey(provider)&&key!=""){
                locked=Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(key),Bind(provider,url),DataProtectionScope.CurrentUser));
            }
            Store.Save(PrefFile,new {version=2,light=light,done=done,compact=compact,provider=provider,model=model,endpoint=url,codex=codex,remember=keep,locked=locked,images=sendImages,amount=amount});
        }catch{if(bubble!=null)Toast("无法保存设置，请检查本地账户权限");}
    }
    void LoadPrefs(){
        if(!File.Exists(PrefFile))return;
        try{
            var p=Store.Load<D>(PrefFile);if(p.Num("version")!=2)return;
            light=p.S("light")=="True";compact=p.S("compact")=="True";done=p.S("done")=="True";
            provider=p.Num("provider");if(provider<0||provider>=vendors.Length)provider=0;
            model=p.S("model");url=provider>=4?p.S("endpoint"):bases[provider];codex=p.S("codex");
            sendImages=p.S("images")=="True";amount=Math.Min(limits.Length-1,Math.Max(0,p.Num("amount")));
            if(WithKey(provider)&&p.S("locked")!=""){
                key=Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(p.S("locked")),Bind(provider,url),DataProtectionScope.CurrentUser));
                keep=true;
            }
        }catch{key="";keep=false;loadNotice="本机配置无法读取，请重新选择模型和 Key";}
    }
    CheckBox Check(string name,bool value){
        return new CheckBox{Content=T(name,13,Soft),IsChecked=value,VerticalContentAlignment=VerticalAlignment.Center,Cursor=System.Windows.Input.Cursors.Hand};
    }
    void Settings(bool onboarding,int select=-1,string error=""){
        if(busy){Toast("请在当前任务结束后切换模型");return;}
        int n=select<0?(onboarding&&provider==0?1:provider):select;
        bool selected=provider==n;bool remote=WithKey(n);
        Action back=()=>{if(onboarding)Tutorial();else Dismiss();};
        var v=V(Pair(T(onboarding?"连接你的模型":"模型设置",23,Ink,true),Ico("关闭","x",back,34,4)));
        v.Children.Add(Space(T("复核方式",13,Muted),1,22,0,7));
        Button sel=null;
        sel=Btn(vendors[n],()=>Menu(sel,vendors,n,id=>{if(id!=n)Settings(onboarding,id);}),n==0?"box":"star",3,44,15,true);
        sel.HorizontalContentAlignment=HorizontalAlignment.Stretch;
        var original=(FrameworkElement)sel.Content;sel.Content=null;sel.Content=Pair(original,Icon("down",Soft,16));
        v.Children.Add(sel);
        var host=Input(selected?url:bases[n],"API 根地址");
        var mid=Input(selected?model:defaults[n],"模型 ID");
        var cli=Input(string.IsNullOrEmpty(codex)?installed:codex,"Codex CLI 路径");
        var password=new PasswordBox{Height=44,Background=B(Field),Foreground=B(Ink),CaretBrush=B(Ink),Padding=M(12,0,12),BorderBrush=B(Edge),BorderThickness=new Thickness(1),VerticalContentAlignment=VerticalAlignment.Center,FontSize=16,Template=(ControlTemplate)FindResource("Field"),MaxLength=2048};
        AutomationProperties.SetName(password,"API Key");
        password.Password=selected?key:"";
        var save=Check("仅在本机记住 Key",selected&&keep);
        var img=Check("同时发送候选图片",selected&&sendImages);
        if(n==0)v.Children.Add(Space(T("在电脑上比对数值和图像，不调用模型。按 DOI 和期刊检索时需要联网查询公开材料。",14,Soft,false,true),0,16));
        if(n==3){
            var browse=Ico("选择 codex.exe","folder",()=>{
                var d=new Microsoft.Win32.OpenFileDialog{Filter="Codex CLI|codex.exe"};
                if(d.ShowDialog(this)==true)cli.Text=d.FileName;
            },41,3);
            v.Children.Add(Space(T("已登录的 Codex CLI",13,Muted),1,14,0,6));
            v.Children.Add(Pair(Space(cli,0,0,7),browse));
        }
        if(n>=4){
            v.Children.Add(Space(T("API 根地址，含版本前缀，例如 https://example.org/v1",13,Muted),1,14,0,6));v.Children.Add(host);
            host.TextChanged+=(s,e)=>{password.Clear();save.IsChecked=false;};
        }
        if(remote){
            v.Children.Add(Space(T("API Key"+(n>=4?"   ·   本机回环服务可留空":""),13,Muted),1,14,0,6));v.Children.Add(password);
            v.Children.Add(Space(save,1,12));
        }
        if(n!=0){
            v.Children.Add(Space(T(n==3?"模型 ID   ·   留空使用本机默认模型":"模型 ID",13,Muted),1,14,0,6));v.Children.Add(mid);
            v.Children.Add(Space(img,1,14));
            string target=n==3?"本机 Codex CLI":(n>=4?"所填服务商":bases[n]);
            v.Children.Add(Space(T("复核时会把候选数值、坐标和图注节选发送给 "+target+"。连接测试只发示例，调用可能产生费用。",13,Muted,false,true),0,14));
        }
        if(keep&&(provider!=n||!remote))v.Children.Add(Space(T("切换后会移除上次记住的 Key。",13,Soft,false,true),0,10));
        var msg=T(error,13,Ink,true,true);v.Children.Add(Space(msg,0,8));
        Action<bool> apply=test=>{
            string dest=host.Text.Trim().TrimEnd('/');
            if(remote){
                Uri uri;
                if(!Uri.TryCreate(dest,UriKind.Absolute,out uri)||string.IsNullOrEmpty(uri.Host)||uri.Query!=""||uri.Fragment!=""||uri.UserInfo!=""||
                    (uri.Scheme!="https"&&!(uri.Scheme=="http"&&uri.IsLoopback))){msg.Text="请填写不含密钥或参数的 HTTPS 根地址";return;}
                if(!uri.IsLoopback&&string.IsNullOrWhiteSpace(password.Password)){msg.Text="请填写这个服务商提供的 API Key";password.Focus();return;}
                if(string.IsNullOrWhiteSpace(mid.Text)){msg.Text="请填写模型 ID";return;}
                if(!string.IsNullOrWhiteSpace(password.Password)&&(dest.Contains(password.Password.Trim())||mid.Text.Contains(password.Password.Trim()))){msg.Text="请不要在地址或模型 ID 中填写 Key";return;}
            }
            if(n==3&&(!File.Exists(cli.Text)||!P.GetFileName(cli.Text).Equals("codex.exe",StringComparison.OrdinalIgnoreCase))){msg.Text="请选择已安装的 codex.exe";return;}
            provider=n;url=remote?dest:"";key=remote?password.Password.Trim():"";
            keep=remote&&save.IsChecked==true;sendImages=n!=0&&img.IsChecked==true;
            if(n==3)codex=cli.Text;
            model=n==0?"":mid.Text.Trim();
            FinishTour();
            if(test)Run("test");
            else{Nav(onboarding?"home":page);Toast(n==0?"已切换为本地复核":"已选择 "+ProviderLabel+"，可以开始复核");}
        };
        var buttons=H();
        if(keep&&selected&&remote)buttons.Children.Add(Btn("移除 Key",()=>{key="";keep=false;SavePrefs();Settings(onboarding,n,"已从本机移除 Key");},null,4));
        if(n!=0)buttons.Children.Add(Space(Btn("保存并测试",()=>apply(true),null,2,41),0,0,8));
        buttons.Children.Add(Btn(onboarding?"开始使用":"保存",()=>apply(false),null,1,41,14));
        buttons.HorizontalAlignment=HorizontalAlignment.Right;
        v.Children.Add(Space(buttons,0,13));
        Dialog(Space(v,27,23,27,25),496,back);
        if(remote)password.Focus();
    }
}
}
