using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Text;
using System.Text.RegularExpressions;
using System.Diagnostics;
using D=System.Collections.Generic.Dictionary<string,object>;
using P=System.IO.Path;
namespace PaperLens{
public partial class Lens{
    class Entry{public string Name,Dir,When;public int Count,Issues;}
    List<Entry> history=new List<Entry>();
    string reportDir="",viewFilter="";D report;
    void ReadHistory(){
        history.Clear();
        if(!Directory.Exists(Store.DefaultFolder))return;
        try{
            foreach(string dir in Directory.EnumerateDirectories(Store.DefaultFolder).OrderByDescending(f=>f)){
                try{
                    var p=P.Combine(dir,"result.json");if(!File.Exists(p))continue;
                    var d=Store.Load<D>(p);
                    history.Add(new Entry{Name=d.S("title","论文复核"),Dir=dir,When=File.GetLastWriteTime(p).ToString("yyyy-MM-dd   HH:mm"),Count=d.Num("papers"),Issues=d.Num("priority")});
                }catch{continue;}
            }
        }catch{loadNotice="无法读取报告目录";}
    }
    void Open(string dir){
        try{
            report=Store.Load<D>(P.Combine(dir,"result.json"));reportDir=dir;
            viewFilter=report.Num("priority")>0?"优先":report.Num("hits")>0?"全部线索":"论文";
            Nav("result");
        }catch{Warn("无法打开记录","记录可能被移动或损坏。",()=>OpenFile(dir),"查看目录");}
    }
    FrameworkElement Wrap(FrameworkElement pageContent){
        var box=Space(pageContent,42,12,42,30);box.MaxWidth=958;return box;
    }
    FrameworkElement History(){
        var shell=Lines(0,0,-1);
        var open=Btn("报告文件夹",()=>{Directory.CreateDirectory(Store.DefaultFolder);OpenFile(Store.DefaultFolder);},"folder",2,38,13);
        Add(shell,Pair(T("复核记录",26,Ink,true),open));
        var input=Input("","按标题或日期搜索");
        var hint=Space(T("按标题或日期搜索",14,Muted),14);hint.IsHitTestVisible=false;var find=new Grid();Add(find,input);Add(find,hint);
        Add(shell,Space(find,0,22,0,12),0,1);
        var list=V();Add(shell,Scroll(list),0,2);
        Action refresh=()=>{
            list.Children.Clear();hint.Visibility=input.Text==""?Visibility.Visible:Visibility.Collapsed;
            foreach(var h in history.Where(x=>(x.Name+x.When).IndexOf(input.Text.Trim(),StringComparison.OrdinalIgnoreCase)>=0)){
                var item=h;
                var r=Pair(V(T(item.Name,16,Ink,true),Space(T(item.When+"      "+item.Count+" 组    ·    "+item.Issues+" 条优先复核",13,Muted),0,5)),Icon("arrow",Muted,18));
                var b=Btn("",()=>Open(item.Dir),null,0,79,14,true);b.Width=double.NaN;b.HorizontalContentAlignment=HorizontalAlignment.Stretch;b.Content=r;b.Padding=M(12,0,15);
                list.Children.Add(b);list.Children.Add(Rule());
            }
            if(list.Children.Count==0)list.Children.Add(Space(V(Middle(Icon("history",Muted,38)),Space(Center(history.Count==0?"还没有复核记录":"没有匹配的记录",17,Soft),0,17,0,20),Middle(Btn("新建复核",New,"new",2))),0,105));
        };
        input.TextChanged+=(s,e)=>refresh();refresh();return Wrap(shell);
    }
    string Locate(D h){
        string loc=h.S("location"),paper=h.S("paper");
        return loc.StartsWith(paper+" · ",StringComparison.Ordinal)?loc:paper+"  "+loc;
    }
    string Details(D h){
        return string.Join("\n",new[]{h.S("id")+"  "+h.S("title"),Locate(h),h.S("detail"),h.S("review")}.Where(x=>!string.IsNullOrWhiteSpace(x)));
    }
    string LocalImage(string name){
        try{
            var full=P.GetFullPath(P.Combine(reportDir,name));
            if(full.StartsWith(reportDir+"\\",StringComparison.OrdinalIgnoreCase)&&File.Exists(full)&&Regex.IsMatch(full,@"(?i)\.(png|jpg|jpeg|webp)$"))return full;
        }catch{}return "";
    }
    FrameworkElement Pic(string name,int max=480){
        var img=new BitmapImage();img.BeginInit();img.DecodePixelWidth=max;img.CacheOption=BitmapCacheOption.OnLoad;img.UriSource=new Uri(name);img.EndInit();img.Freeze();
        return new Image{Source=img,MaxHeight=max==480?190:520,Stretch=Stretch.Uniform};
    }
    void Detail(D h){
        var list=V(Pair(T(h.S("title"),21,Ink,true,true),Ico("关闭","x",Dismiss)));
        var source=report.Docs("items").FirstOrDefault(x=>x.S("paper")==h.S("paper"));
        list.Children.Add(Space(T(h.S("paper")+"     "+h.S("id")+"     "+(source==null?"":source.S("title")),13,Muted,false,true),0,12,0,12));
        list.Children.Add(Box(T(h.S("location"),14,Soft,false,true),Field,12,15));
        list.Children.Add(Space(T(h.S("detail"),15,Ink,false,true),0,17,0,10));
        var rowData=h.Obj("sample");
        if(rowData.Count>0){
            var table=Row(-1,-1,-1,-1);
            var names=new[]{rowData.S("from"),rowData.S("to")+" 预期",rowData.S("to")+" 实际","差值"};
            int i=0;
            foreach(var k in new[]{"value","expected","actual","difference"}){
                var cell=V(Center(names[i],13,i==3?Opp:Muted),Space(Center(rowData.S(k),23,i==3?Opp:Ink,true),0,5));
                var pad=Box(cell,i==3?Accent:Field,12,13);pad.ToolTip=rowData.S(k);
                Add(table,Space(pad,3,0,3),i++);
            }
            list.Children.Add(Space(table,0,7,0,10));
        }
        var imgPaths=h.Arr("images").OfType<string>().Select(LocalImage).Where(s=>s!="").Distinct().Take(6).ToList();
        if(imgPaths.Count>0){
            var row=Row(-1,-1);
            for(int i=0;i<(imgPaths.Count+1)/2;i++)row.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            int n=0;foreach(string path in imgPaths){
                var p=path;
                try{
                    var b=Btn("",()=>Dialog(Space(V(Pair(T("图像对照",20,Ink,true),Ico("返回","back",()=>Detail(h))),Space(Pic(p,1100),0,18)),23,19,23,23),920,()=>Detail(h)),null,3,210);
                    b.Width=double.NaN;b.Tag=new CornerRadius(12);b.Content=Pic(p);b.HorizontalContentAlignment=HorizontalAlignment.Stretch;
                    Add(row,Space(b,3,4,3,4),n%2,n/2);n++;
                }catch{}
            }
            list.Children.Add(row);
        }
        if(h.S("review")!=""){list.Children.Add(Space(T("复核建议",15,Ink,true),0,16));list.Children.Add(Space(T(h.S("review"),14,Soft,false,true),0,6));}
        var buttons=H(Btn("复制这一条",()=>CopyText(Details(h)),"copy",2),Space(Btn("报告目录",()=>OpenFile(reportDir),"folder",1),8));
        buttons.HorizontalAlignment=HorizontalAlignment.Right;list.Children.Add(Space(buttons,0,24));
        Dialog(Space(list,26,22,26,24),672);
    }
    FrameworkElement Finding(D h){
        var title=Pair(T(h.S("title"),16,Ink,true),Icon("arrow",Muted,18));
        var hint=T(Locate(h),13,Muted);hint.ToolTip=h.S("location");
        var detail=T(h.S("detail").Replace("\r"," ").Replace("\n"," "),14,Soft);
        var b=Btn("",()=>Detail(h),null,0,111,14,true);
        b.Width=double.NaN;b.HorizontalContentAlignment=HorizontalAlignment.Stretch;b.Padding=M(13,0,16);
        b.Content=V(title,Space(detail,0,7),Space(hint,0,6));b.ToolTip="查看坐标和复核详情";
        return b;
    }
    void Export(){
        var dlg=new Microsoft.Win32.SaveFileDialog{FileName="PaperLens-"+P.GetFileName(reportDir)+".md",Filter="Markdown 报告|*.md|文本报告|*.txt",OverwritePrompt=true};
        if(dlg.ShowDialog(this)!=true)return;
        try{File.WriteAllText(dlg.FileName,Brief(),new UTF8Encoding(true));Toast("报告已导出");}catch{Toast("无法写入文件，请换个目录");}
    }
    string Brief(){
        var t=new StringBuilder();
        t.AppendLine("# "+report.S("title")).AppendLine().AppendLine(report.S("summary")).AppendLine(report.S("warning")).AppendLine(report.S("model"));
        t.AppendLine("\n## 材料与覆盖范围\n");
        foreach(var p in report.Docs("items"))t.AppendLine("- "+p.S("paper")+"  "+p.S("title")+"  "+p.S("doi")+"  "+p.S("note"));
        t.AppendLine("\n## 复核线索\n");
        foreach(var h in report.Docs("findings"))t.AppendLine("### "+Details(h).Replace("\n","\n\n")).AppendLine();
        t.AppendLine("本报告记录可复查的差异，尚需回到原文、图注和原始材料判断原因。");
        return t.ToString();
    }
    FrameworkElement Results(){
        var shell=Lines(0,-1);
        var head=Pair(T(report.S("title"),23,Ink,true),H(Ico("打开报告文件夹","folder",()=>OpenFile(reportDir),38,2),Space(Btn("导出报告",Export,"save",1,38,13),8)));
        head.ToolTip=report.S("title");Add(shell,head);
        var content=V();
        var row=Row(-1,-1,-1,-1);
        string[] keys={"papers","values","pairs","priority"},titles={"纳入记录","表格数值","图像对","优先复核"};
        for(int k=0;k<4;k++)Add(row,V(T(report.F(keys[k]),27,Ink,true),Space(T(titles[k],13,Muted),0,3)),k);
        content.Children.Add(Space(Box(row,Field,17,21),0,22,0,16));
        foreach(var field in new[]{"summary","warning","model"})if(report.S(field)!="")content.Children.Add(Space(T(report.S(field),field=="summary"?15:13,field=="summary"?Ink:Soft,false,true),1,1,2,6));
        var tabs=H();var entries=V();int n=0;D[] filtered=null;Action more=null;
        more=()=>{
            if(entries.Children.Count>0&&n>0)entries.Children.RemoveAt(entries.Children.Count-1);
            foreach(var hit in filtered.Skip(n).Take(24)){entries.Children.Add(Finding(hit));entries.Children.Add(Rule());n++;}
            if(n<filtered.Length)entries.Children.Add(Space(Middle(Btn("再看 24 条",more,"down",2)),0,16));
            if(n==0)entries.Children.Add(Space(T("当前范围没有可显示的线索。请在「论文」中查看实际读取的材料。",14,Muted,false,true),5,25));
        };
        Action choose=null;choose=()=>{
            tabs.Children.Clear();entries.Children.Clear();
            foreach(var name in new[]{"优先","全部线索","论文"}){
                var k=name;int c=report.Num(k=="优先"?"priority":k=="论文"?"papers":"hits");
                tabs.Children.Add(Space(Btn(name+" "+c,()=>{viewFilter=k;choose();},null,viewFilter==k?3:4,34,13),0,0,4));
            }
            if(viewFilter=="论文"){
                foreach(var p in report.Docs("items")){
                    var item=p;
                    var title=T(item.S("paper")+"    "+item.S("title"),15,Ink,true,true);
                    var info=V(title,Space(T(item.S("note"),13,Soft,false,true),0,6));
                    if(item.S("doi")!=""){
                        var link=Btn(item.S("doi"),()=>CopyText(item.S("doi")),"copy",4,34,13);link.HorizontalAlignment=HorizontalAlignment.Left;link.ToolTip="复制 DOI";var links=H(link);
                        if(Regex.IsMatch(item.S("doi"),@"^10\.\d{4,9}/[-A-Za-z0-9._/();:]+$")){
                            links.Children.Add(Btn("打开原文",()=>{try{Process.Start("https://doi.org/"+item.S("doi"));}catch{CopyText(item.S("doi"));}},"arrow",2,33,13));
                        }
                        info.Children.Add(links);
                    }
                    entries.Children.Add(Space(info,6,14,10,14));entries.Children.Add(Rule());
                }
                if(entries.Children.Count==0)entries.Children.Add(Space(T("没有查到可用材料。可以缩短检索词，或直接导入原始文件。",14,Soft,false,true),6,22));
            }else{
                n=0;filtered=report.Docs("findings").Where(h=>viewFilter!="优先"||h.S("priority")=="True").ToArray();more();
            }
        };
        choose();content.Children.Add(Space(tabs,0,13,0,12));content.Children.Add(Rule());content.Children.Add(entries);
        if(report.Docs("items").Any(k=>k.S("journal")=="模拟样本"))content.Children.Add(Space(Middle(Btn("换一篇论文试试",New,"right",2,40)),0,23));
        Add(shell,Scroll(Space(content,0,0,8,16)),0,1);
        return Wrap(shell);
    }
    void Method(string card){
        var lines=card.Split('\n').Select(k=>k.Trim()).Where(k=>k!="").ToList();
        var v=V(Pair(T(lines[0],19,Ink,true,true),Ico("关闭","x",Dismiss)));
        var link=Regex.Match(card,@"\[(.+?)\]\((https://www\.bilibili\.com/video/[A-Za-z0-9]+/\?t=\d+)\)");
        foreach(string line in lines.Skip(1)){
            var parts=Regex.Match(line,@"^- \*\*(.+?)\*\*\s*(.*)");
            if(parts.Success){v.Children.Add(Space(T(parts.Groups[1].Value,14,Muted,true),0,18,0,5));v.Children.Add(T(parts.Groups[2].Value,15,Ink,false,true));}
        }
        if(link.Success){var btn=Btn("查看公开来源",()=>{try{Process.Start(link.Groups[2].Value);}catch{CopyText(link.Groups[2].Value);}},"arrow",2);
            v.Children.Add(Space(T(link.Groups[1].Value,12,Muted,false,true),0,22,0,10));v.Children.Add(btn);}
        Dialog(Space(v,27,23,27,25),563);
    }
    bool broaderMethods;
    FrameworkElement Methods(){
        var shell=Lines(0,0,0,-1);
        string source=P.Combine(Store.Skill,"references",broaderMethods?"checklist.md":"video-cases.md");
        if(!File.Exists(source))return Wrap(T("缺少 Skill 方法卡，请完整解压。"));
        var cards=Regex.Split(File.ReadAllText(source,Encoding.UTF8),@"(?m)^### ").Skip(1).Select(x=>x.Split(new[]{"\n## "},StringSplitOptions.None)[0]).ToArray();
        var switcher=H(Btn("复算方法",()=>{broaderMethods=false;Nav("methods");},null,broaderMethods?4:3,36,13),
            Space(Btn("综合清单",()=>{broaderMethods=true;Nav("methods");},null,broaderMethods?3:4,36,13),4));
        Add(shell,Pair(T("方法库",26,Ink,true),switcher));
        Add(shell,Space(T(broaderMethods?cards.Length+" 项复核指南。按材料查依据、看反证，缺少原件时保留问题。":cards.Length+" 张方法卡。点开查看复算步骤、限制和公开出处。",14,Muted,false,true),0,8),0,1);
        var search=Input("","搜索方法");var hint=Space(T(broaderMethods?"搜索引文、伦理、代码……":"搜索公式、图像、对照……",14,Muted),14);hint.IsHitTestVisible=false;var box=new Grid();Add(box,search);Add(box,hint);
        Add(shell,Space(box,0,20,0,12),0,2);var v=V();Add(shell,Scroll(v),0,3);
        Action fill=()=>{
            v.Children.Clear();hint.Visibility=search.Text==""?Visibility.Visible:Visibility.Collapsed;
            foreach(var x in cards.Where(c=>c.IndexOf(search.Text.Trim(),StringComparison.OrdinalIgnoreCase)>=0)){
                var card=x;var title=x.Split('\n')[0].Trim();var b=Btn("",()=>Method(card),null,0,54,14,true);b.Width=double.NaN;b.Padding=M(13,0,17);
                b.HorizontalContentAlignment=HorizontalAlignment.Stretch;b.Content=Pair(T(title,15,Ink,true),Icon("arrow",Muted,16));v.Children.Add(b);v.Children.Add(Rule());
            }
            if(v.Children.Count==0)v.Children.Add(Space(T("没有找到相关方法，换个关键词试试。",14,Muted),10,22));
        };
        search.TextChanged+=(s,e)=>fill();fill();return Wrap(shell);
    }
}
}
