package mira.syntax;

import haxe.ds.ObjectMap;
import mira.lex.Token;
import mira.types.Type;

// Optional, per-compilation identity map. Equal-looking AST nodes at
// different source locations must not share their diagnostic anchor.
typedef LexicalBinding = {
    final name:String;
    final kind:String;
    final anchor:Token;
}

typedef LexicalSite = {
    final binding:LexicalBinding;
    final kind:String;
    final slot:Int;
}

class ExpressionOrigins {
    public final trackBindings:Bool;
    public final bindingOccurrences:Array<{binding:LexicalBinding,tokens:Array<Token>,declaration:Bool}> = [];
    public final globalReferences:Array<{name:String,tokens:Array<Token>}> = [];
    final anchors = new ObjectMap<Dynamic,Token>();
    final selectorLabels = new ObjectMap<Dynamic,Array<Token>>();
    final bindingTypes = new ObjectMap<Dynamic,Array<Null<Type>>>();
    final referenceBindings = new ObjectMap<Dynamic,LexicalBinding>();
    final declarationSites = new ObjectMap<Dynamic,Array<LexicalSite>>();

    public function new(trackBindings:Bool = false) {
        this.trackBindings = trackBindings;
    }

    public function recordBinding(binding:LexicalBinding,tokens:Array<Token>,declaration:Bool,?reference:Expr):Void {
        if (trackBindings && tokens.length > 0) {
            bindingOccurrences.push({binding:binding,tokens:tokens,declaration:declaration});
            if (!declaration && reference != null) referenceBindings.set(reference,binding);
        }
    }

    public function bindingOf(reference:Expr):Null<LexicalBinding> return referenceBindings.get(reference);

    // Owner is an actual declaration token or expression object, not a
    // coordinate or spelling. Definition.canonical preserves origin identity.
    public function recordSite(owner:Dynamic,binding:LexicalBinding,kind:String,slot:Int):Void {
        if (!trackBindings) return;
        var sites = declarationSites.get(owner);
        if (sites == null) {
            sites = [];
            declarationSites.set(owner,sites);
        }
        sites.push({binding:binding,kind:kind,slot:slot});
    }

    public function sitesOf(owner:Dynamic):Null<Array<LexicalSite>> return declarationSites.get(owner);

    public function recordGlobal(name:String,tokens:Array<Token>):Void {
        if (trackBindings && tokens.length > 0) globalReferences.push({name:name,tokens:tokens});
    }

    public function remember(expr:Expr, token:Token):Expr {
        switch (expr) {
            case Placeholder: // Nullary enum singleton; not a useful diagnostic anchor.
            default: anchors.set(expr,token);
        }
        return expr;
    }

    // Only composite source ranges need a new anchor record. The original
    // token coordinates remain unchanged for navigation and lexical queries.
    public function rememberRange(expr:Expr, anchor:Token, first:Token, last:Token):Expr {
        if (first.file != anchor.file || last.file != anchor.file)
            return remember(expr,anchor);
        if (first.line == anchor.line && first.column == anchor.column
            && last.endLine == anchor.endLine && last.endColumn == anchor.endColumn)
            return remember(expr,anchor);
        return remember(expr,new Token(anchor.kind,anchor.value,anchor.line,anchor.column,
            anchor.file,anchor.endLine,anchor.endColumn,
            {line:first.line,column:first.column,endLine:last.endLine,endColumn:last.endColumn}));
    }

    public function get(expr:Expr):Null<Token> return anchors.get(expr);

    public function rememberSelector(expr:Expr, labels:Array<Token>):Expr {
        selectorLabels.set(expr,labels);
        return expr;
    }

    public function labelsOf(expr:Expr):Null<Array<Token>> return selectorLabels.get(expr);

    public function annotate(expr:Expr, types:Array<Null<Type>>):Expr {
        if (Lambda.exists(types,t -> t != null)) bindingTypes.set(expr,types);
        return expr;
    }

    public function annotations(expr:Expr):Null<Array<Null<Type>>> return bindingTypes.get(expr);

    // Only for a reconstructed ancestor with identical constructor, binding
    // names, selector and type fields. Its lexical identity and original
    // source extent still describe the same source occurrence.
    public function inheritRebuilt(rewritten:Expr,original:Expr):Expr {
        if (rewritten == original) return original;
        final annotations = bindingTypes.get(original);
        if (annotations != null) bindingTypes.set(rewritten,annotations);
        final sites = declarationSites.get(original);
        if (sites != null) declarationSites.set(rewritten,sites);
        final binding = referenceBindings.get(original);
        if (binding != null) referenceBindings.set(rewritten,binding);
        return inherit(rewritten,original);
    }

    public function inherit(rewritten:Expr, original:Expr):Expr {
        final token = get(original);
        final labels = labelsOf(original);
        if (labels != null && rewritten != original) rememberSelector(rewritten,labels);
        return token == null ? rewritten : remember(rewritten,token);
    }
}
