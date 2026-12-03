package mira.syntax;

import mira.lex.Token;
import mira.resolve.Symbols;

// Static selector occurrences, not a runtime call graph. Canonical names are
// assigned by the resolver, so aliases and abbreviated calls share identity.
class UsageReport {
    public static function build(program:Array<Definition>, origins:ExpressionOrigins, ?includeLabels:Bool = false):Dynamic {
        final targets = new Map<String,Definition>();
        for (d in program) if (d.isFunction()) targets.set(d.selector(),d);
        final rows:Array<Dynamic> = [];
        for (d in program) {
            if (d.body == null || d.isAbstractContract) continue;
            final caller = d.isStatement ? null : d.isFunction() ? d.selector() : d.name;
            function visit(expr:Expr):Void {
                function reference(selector:String,kind:String,host:Bool):Void {
                    final token = origins.get(expr);
                    if (token == null) return; // synthesized nodes have no source occurrence
                    final target = host ? null : targets.get(selector);
                    final category = host ? "host" : target != null ? "declared"
                        : Symbols.nativeSelectors().indexOf(selector) >= 0 ? "native" : "unclassified";
                    final row:Dynamic = {
                        symbol:selector, kind:kind, category:category,
                        caller:caller, callerModule:d.modulePath,
                        file:token.file, line:token.line, column:token.column,
                        endLine:token.endLine, endColumn:token.endColumn,
                        declaration:target == null ? null : location(target.origin)
                    };
                    if (includeLabels) {
                        final labels = origins.labelsOf(expr);
                        row.labels = labels == null ? [] : [for (label in labels) {
                            file:label.file,line:label.line,column:label.column,
                            endLine:label.endLine,endColumn:label.endColumn
                        }];
                    }
                    rows.push(row);
                }
                switch (expr) {
                    case Call(selector,args):
                        reference(selector,"call",false); for (arg in args) visit(arg);
                    case Section(selector,args):
                        reference(selector,"section",false); for (arg in args) visit(arg);
                    case HostCall(selector,args):
                        reference(selector,"call",true); for (arg in args) visit(arg);
                    case HostSection(selector,args):
                        reference(selector,"section",true); for (arg in args) visit(arg);
                    case Sequence(args) | Record(_,args) | Steps(args):
                        for (arg in args) visit(arg);
                    case FieldGet(receiver,_) | OptionalFieldGet(receiver,_,_): visit(receiver);
                    case Match(value,_,handlers):
                        visit(value); for (handler in handlers) visit(handler);
                    case Variant(_,_,payload): if (payload != null) visit(payload);
                    case ValidateResult(value,_,_): visit(value);
                    case Validate(value,_,success,failure): visit(value); visit(success); visit(failure);
                    case Conditional(condition,yes,no): visit(condition); visit(yes); visit(no);
                    case Block(_,body) | Local(_,body): visit(body);
                    case Binary(_,left,right) | OperatorSection(_,left,right): visit(left); visit(right);
                    case Apply(callee,arg): visit(callee); if (arg != null) visit(arg);
                    case Name(_) | HostRef(_) | Numeric(_) | Text(_) | BooleanLiteral(_) | FieldAccessor(_) | FieldSection(_) | Placeholder:
                }
            }
            visit(d.body);
        }
        rows.sort(function(a,b) {
            var order = Reflect.compare(a.file == null ? "" : a.file,b.file == null ? "" : b.file);
            if (order == 0) order = Reflect.compare(a.line,b.line);
            if (order == 0) order = Reflect.compare(a.column,b.column);
            if (order == 0) order = Reflect.compare(a.symbol,b.symbol);
            return order;
        });
        return {schemaVersion:1,level:"resolved-selectors",occurrences:rows};
    }

    static function location(token:Token):Dynamic
        return {file:token.file,line:token.line,column:token.column};
}
