using System;
using System.Linq;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Automation;
using System.Text.RegularExpressions;
using Microsoft.Win32;
using P=System.IO.Path;
namespace PaperLens{
public partial class Lens{
    TextBox entry;string input="";string[] pathsIn=new string[0];int journal,amount=1;
    string[] journals={"全部期刊","Nature","Science"};
    int[] limits={1,3,5,10,20,50,100};
    FrameworkElement Home(){
        var stack=V();stack.MaxWidth=732;stack.VerticalAlignment=VerticalAlignment.Center;
        stack.Margin=M(35,4,35,84);
        var word=T("PaperLens",49,Ink,true);word.FontFamily=new FontFamily("Segoe UI Variable Display, Segoe UI");
        stack.Children.Add(Middle(H(Mark(63,Ink),Space(word,12,0,0,4))));
        stack.Children.Add(Space(Center("让每个人都能自己查论文",17,Soft),0,8,0,34));
        entry=Input(input,"输入论文链接、DOI 或检索词");
        entry.Height=70;entry.FontSize=17;entry.BorderThickness=new Thickness(0);entry.Padding=new Thickness(0);
        entry.VerticalContentAlignment=VerticalAlignment.Top;entry.TextWrapping=TextWrapping.Wrap;entry.AcceptsReturn=true;
        entry.MaxLength=8000; entry.VerticalScrollBarVisibility=ScrollBarVisibility.Auto;
        var inputArea=new Grid();
        var hint=T("粘贴论文链接、DOI，或输入英文关键词",16,Muted);hint.IsHitTestVisible=false;
        hint.VerticalAlignment=VerticalAlignment.Top;
        Add(inputArea,entry);Add(inputArea,hint);
        hint.Visibility=input!=""?Visibility.Collapsed:Visibility.Visible;
        entry.TextChanged+=(s,e)=>{input=entry.Text;hint.Visibility=input!=""?Visibility.Collapsed:Visibility.Visible;};
        entry.PreviewKeyDown+=(s,e)=>{if(e.Key==Key.Enter&&Keyboard.Modifiers!=ModifierKeys.Shift){e.Handled=true;Submit();}};
        if(pathsIn.Length>0){
            entry.Visibility=Visibility.Collapsed;hint.Visibility=Visibility.Collapsed;
            var file=H(Icon(Directory.Exists(pathsIn[0])?"folder":"doc",Soft,22),Space(T(P.GetFileName(pathsIn[0])+(pathsIn.Length>1?" 等 "+pathsIn.Length+" 个文件":""),15),12));
            var chip=Pair(file,Ico("取消选择","x",()=>{pathsIn=new string[0];Nav("home");},34));
            chip.ToolTip=string.Join("\n",pathsIn.Take(12));chip.Height=70;Add(inputArea,chip);
        }
        var tools=H(Ico("添加文件或文件夹","plus",AttachmentMenu,35,3));
        var direct=T("按论文标识查找",13,Muted);
        var search=H(WithDrop(journals[journal],"globe",b=>Menu(b,journals,journal,i=>{journal=i;Nav("home");})),
          WithDrop(limits[amount]+" 篇",null,b=>Menu(b,limits.Select(n=>n+" 篇").ToArray(),amount,i=>{amount=i;Nav("home");})));
        if(pathsIn.Length==0){
            tools.Children.Add(Space(search,5));tools.Children.Add(Space(direct,16));
            Action mode=()=>{bool doi=IsDoi(input);direct.Visibility=doi?Visibility.Visible:Visibility.Collapsed;search.Visibility=!doi?Visibility.Visible:Visibility.Collapsed;};
            entry.TextChanged+=(s,e)=>mode();mode();
        }else tools.Children.Add(Space(T("本地材料",13,Soft),11));
        var modeBtn=WithDrop(ProviderLabel,provider==0?null:"star",b=>Settings(false));modeBtn.ToolTip="选择模型或切换为本地复核";
        var launch=Ico("开始复核　Enter","up",Submit,42,1);launch.Content=Icon("up",Opp,23,2.3);
        var bottom=Pair(tools,H(modeBtn,Space(launch,7)));
        var core=V(Space(inputArea,9,5,9,3),bottom);
        var field=Box(core,Field,28,14,Edge);
        entry.GotKeyboardFocus+=(s,e)=>field.BorderBrush=B(light?"#ACACAF":"#525254");
        entry.LostKeyboardFocus+=(s,e)=>field.BorderBrush=B(Edge);
        field.MouseLeftButtonDown+=(s,e)=>{if(pathsIn.Length==0)entry.Focus();};
        stack.Children.Add(field);
        var shortcuts=H();
        foreach(var n in new[]{1,2}){
            int k=n;var b=Btn("查 "+journals[k],()=>Quick(k),"search",2,38,13);
            b.ToolTip="直接查 "+journals[k]+" 主刊的公开材料，沿用当前关键词（"+limits[amount]+" 篇）";
            shortcuts.Children.Add(Space(b,0,0,10));
        }
        shortcuts.Children.Add(Btn("试跑示例",()=>Run("demo"),"play",2,38,13));
        stack.Children.Add(Space(Middle(shortcuts),0,21));
        var g=Lines(-1,42);
        Add(g,stack);
        Add(g,Space(Center(provider==0?"可拖入 PDF、文本、表格和图片   ·   本地复核无需 Key":"模型会收到候选数据摘要"+(sendImages?"和配图":"")+"   ·   使用服务商额度",12,Muted),4,0,4,14),0,1);
        return g;
    }
    bool IsDoi(string s){return Regex.IsMatch(s??"", @"(?i)(https?://|(?:^|\s|:)10\.\d{4,9}/|^www\.|^\s*PMC\d+|^\s*PMID:)");}
    void Quick(int j){if(pathsIn.Length>0){Toast("请先取消选择文件，再按期刊检索");return;}if(IsDoi(input)){Toast("已经识别到论文标识，请点击输入框右侧箭头直接复核");return;}journal=j;Run("search");}
    void Submit(){
        if(pathsIn.Length>0){Run("local");return;}
        input=input.Trim();
        if(input==""&&journal==0){Toast("请贴入论文链接、输入关键词，或选择一本期刊");entry.Focus();return;}
        Run(IsDoi(input)?"doi":"search");
    }
    void AttachmentMenu(){
        Dialog(Space(V(Pair(T("添加材料",20,Ink,true),Ico("关闭","x",Dismiss)),Space(Btn("选择文件",()=>{Dismiss();Choose(false);},"paperclip",3,48,15,true),0,18,0,9),
        Btn("选择文件夹",()=>{Dismiss();Choose(true);},"folder",3,48,15,true),Space(T("每篇论文放在一个一级子文件夹。表格和图片按目录分组，PDF 和文字稿可跨篇比对。",13,Muted,false,true),1,16)),23,17,23,24),405);
    }
    void Choose(bool folder){
        if(folder){string path=Store.SelectFolder(this,"选择材料目录");if(path!=null)Attach(new[]{path});return;}
        var dlg=new OpenFileDialog{Title="选择论文、文字稿、表格或图片",Multiselect=true,Filter="论文与附件|*.xlsx;*.xlsm;*.csv;*.tsv;*.pdf;*.txt;*.md;*.markdown;*.jpg;*.jpeg;*.png;*.tiff;*.tif;*.webp|所有文件|*.*"};
        if(dlg.ShowDialog(this)==true)Attach(dlg.FileNames);
    }
    void Attach(string[] v){
        if(v==null||v.Length==0)return;
        if(v.Length>1&&v.Any(x=>Directory.Exists(x))){Warn("一次选择一个目录","可以把多篇论文分别放入同一个目录的子文件夹，再拖入该目录。");return;}
        pathsIn=v;Nav("home");
    }
    void FinishTour(){done=true;SavePrefs();Dismiss();}
    void Tutorial(){
        if(busy){Toast("这次复核结束后就能打开引导");return;}
        Action skip=()=>{FinishTour();Nav("home");};
        var head=Pair(Space(H(Mark(33,Ink),Space(T("PaperLens",19,Ink,true),8)),0),Ico("直接进入","x",skip,34,4));
        var v=V(head,Space(T("第一次查论文",26,Ink,true),0,25,0,20));
        string[,] steps={{"link","放入论文","粘贴 DOI、期刊链接，或直接把文件拖入窗口。"},{"search","选择复核方式","本地先查数据。填入 Key 后，可以请模型解释。"},{"box","用示例试一遍","点开 B9，看看 0.01 的差值怎么算出来。"}};
        for(int i=0;i<3;i++){
            var line=Row(56,-1);var circle=Box(Icon(steps[i,0],Ink,21),Field,22);circle.Width=circle.Height=43;circle.HorizontalAlignment=HorizontalAlignment.Left;circle.VerticalAlignment=VerticalAlignment.Top;
            Add(line,circle);Add(line,V(T(steps[i,1],16,Ink,true),Space(T(steps[i,2],14,Muted,false,true),0,4)),1);
            v.Children.Add(Space(line,0,0,0,20));
        }
        var c=Row(-1,-1);Add(c,Space(Btn("连接模型",()=>Settings(true),"key",2,44,15),0,0,6));
        Add(c,Space(Btn("试跑示例",()=>{FinishTour();Run("demo");},"play",1,44,15),6),1);
        v.Children.Add(Space(c,0,8,0,6));v.Children.Add(Middle(Btn("直接进入",skip,null,4,36,13)));
        Dialog(Space(v,30,22,30,12),504,skip);
    }
}
}
