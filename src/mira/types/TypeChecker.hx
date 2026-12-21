package mira.types;

import mira.MiraError;
import mira.HostEnvironment;
import mira.syntax.Definition;
import mira.syntax.Expr;
import mira.types.NativeVariants.NativeCase;
import mira.syntax.ExpressionOrigins;
import mira.lex.Token;

private typedef LocalScheme = {
    var type:Type;
    var quantified:Map<Int,Bool>;
    var narrowed:Null<NumericRange>;
    var present:Null<Array<String>>;
    var textChoices:Null<TextChoices>;
    var length:Null<NumericRange>;
}

// Local plan metadata, never entries in the checker's substitution.
private typedef JoinLeafEvidence = {
    var parent:Int;
    var upper:Null<Type>;
    var mixedNumeric:Bool;
}

private typedef CovariantJoinPlan = {
    var type:Type;
    var narrow:Null<Array<Int>>;
}

// Experimental, target-independent inference. No code generation or evaluation.
class TypeChecker {
    final bindings = new Map<Int, Type>();
    // Rigid variables stand for arbitrary caller-chosen types while checking
    // an explicitly generic body. Instantiating its finished signature is flexible.
    final rigid = new Map<Int,Bool>();
    final definitions = new Map<String, Definition>();
    final inferred = new Map<String, Type>();
    final active = new Map<String, Type>();
    final lacks = new Map<Int, Map<String,Bool>>();
    final scalarEq = new Map<Int,Bool>();
    final guiState = new Map<Int,Bool>();
    var hasGui = false;
    // Proof facts belong to expressions, not the public inference algebra.
    final ranges = new haxe.ds.ObjectMap<Dynamic,NumericRange>();
    // Positive presence facts are immutable snapshots, never type identities.
    final presentFields = new haxe.ds.ObjectMap<Dynamic,Array<String>>();
    final globalPresence = new Map<String,Array<String>>();
    final textFacts = new haxe.ds.ObjectMap<Dynamic,TextChoices>();
    final globalTextFacts = new Map<String,TextChoices>();
    final lengthFacts = new haxe.ds.ObjectMap<Dynamic,NumericRange>();
    final globalLengths = new Map<String,NumericRange>();
    final globalIntegerRanges = new Map<String,NumericRange>();
    final provenPresence:Null<haxe.ds.ObjectMap<Dynamic,Bool>>;
    final integers = new haxe.ds.ObjectMap<Dynamic,Bool>();
    final wideObservations = new haxe.ds.ObjectMap<Dynamic,NumericRange>();
    final guards:Null<haxe.ds.ObjectMap<Dynamic,NumericGuard>>;
    final comparisons:Null<haxe.ds.ObjectMap<Dynamic,ScalarComparison>>;
    final scalarMatches:Null<haxe.ds.ObjectMap<Dynamic,Array<NativeCase>>>;
    final scalarEncodings = new Map<String,Map<String,NativeCase>>();
    final comparisonInputs:Array<{expr:Expr,type:Type,owner:Null<String>}> = [];
    var nextId = 0;
    var origin:Token;
    // Opt-in IDE query: retain just the requested lexical environment.
    var scopeLine:Int = -1;
    var scopeColumn:Int = -1;
    var inspectedScope:Null<Map<String,LocalScheme>> = null;
    var inspectedOwner:Null<String> = null;

    // Opt-in source type report: keep unresolved type objects until the
    // ordinary checking pass has completed. Never re-infer an expression.
    var collectSourceTypes = false;
    final sourceTypes:Array<{anchor:Token,type:Type,owner:Null<String>,kind:String}> = [];

    final origins:ExpressionOrigins;

    final host:HostEnvironment;
    final visibility:TypeVisibility;
    var moduleOwner:Null<String> = null;

    public function new(origins:ExpressionOrigins,host:HostEnvironment,?guards:haxe.ds.ObjectMap<Dynamic,NumericGuard>,?visibility:TypeVisibility,?comparisons:haxe.ds.ObjectMap<Dynamic,ScalarComparison>,?scalarMatches:haxe.ds.ObjectMap<Dynamic,Array<NativeCase>>,?provenPresence:haxe.ds.ObjectMap<Dynamic,Bool>) {
        this.comparisons = comparisons;
        this.scalarMatches = scalarMatches;
        this.provenPresence = provenPresence;
        this.guards = guards;
        this.visibility = visibility == null ? new TypeVisibility() : visibility;
        this.origins = origins;
        this.host = host;
    }

    function prepare(program:Array<Definition>):Void {
        for (d in program) if (!d.isStatement) {
            definitions.set(d.isFunction() ? d.selector() : d.name, d);
            if (d.guiPrimitive) hasGui = true;
            if (d.scalarValue != null) switch (d.body) {
                case Variant(SumType(name,alternatives,_),tag,payload):
                    if (!scalarEncodings.exists(name)) scalarEncodings.set(name,new Map<String,NativeCase>());
                    final encoding = if (payload == null) NativeCase.Literal(d.scalarValue) else {
                        final domain = NativeVariants.domain(alternatives.get(tag));
                        if (domain == null) fail("Unknown native payload representation");
                        NativeCase.Payload(domain);
                    };
                    scalarEncodings.get(name).set(tag,encoding);
                default: fail("Invalid scalar constructor metadata");
            }
        }
        final graph = new Dependencies(program);
        for (group in graph.ordered()) checkGroup(group,graph.recursive(group));
        for (d in program) if (d.isExported && !d.isStatement) {
            origin = d.origin;
            final name = d.isFunction() ? d.selector() : d.name;
            visibility.requirePublic(inferred.get(name),origin,prune);
        }
    }

    public function check(program:Array<Definition>):Array<Dynamic> {
        prepare(program);
        final result:Array<Dynamic> = [];
        for (d in program) {
            origin = d.origin;
            moduleOwner = d.modulePath;
            final name = d.isStatement ? "<expression>" : d.isFunction() ? d.selector() : d.name;
            final type = d.isStatement ? infer(d.body, new Map<String, LocalScheme>()) : declaration(name);
            final exposed = d.isExported ? visibility.view(type,null,prune) : type;
            final item:Dynamic = {name:name, type:show(exposed), schema:describe(exposed), line:d.origin.line, column:d.origin.column, file:d.origin.file};
            if (d.modulePath != null) {
                Reflect.setField(item,"module",d.modulePath);
                Reflect.setField(item,"exported",d.isExported);
                if (d.isExported) Reflect.setField(item,"explicitSignature",d.hasPublicSignature);
                if (d.isAbstractContract) Reflect.setField(item,"abstractContract",true);
                if (d.isExtern()) Reflect.setField(item,"extern",true);
            }
            result.push(item);
        }
        // Resolve after inference, not at the operator: a later constraint
        // in a body or recursive group may determine the representation.
        if (comparisons != null) {
            for (item in comparisonInputs) {
                moduleOwner = item.owner;
                switch (representation(item.type)) {
                    case NumberType | IntegerType: comparisons.set(item.expr,ScalarComparison.Numeric);
                    case TextType | BooleanType: comparisons.set(item.expr,ScalarComparison.Strict);
                    default: // a polymorphic body is emitted once
                }
            }
        }
        return result;
    }

    public function inspectSourceTypes(program:Array<Definition>):Dynamic {
        collectSourceTypes = true;
        final declarations = check(program);
        collectSourceTypes = false;
        final expressions:Array<Dynamic> = [];
        for (item in sourceTypes) {
            final anchor = item.anchor;
            final span = anchor.expression;
            final type = visibility.view(item.type,item.owner,prune);
            expressions.push({
                kind:item.kind,type:show(type),
                line:span == null ? anchor.line : span.line,
                column:span == null ? anchor.column : span.column,
                endLine:span == null ? anchor.endLine : span.endLine,
                endColumn:span == null ? anchor.endColumn : span.endColumn,
                anchor:{line:anchor.line,column:anchor.column,endLine:anchor.endLine,endColumn:anchor.endColumn}
            });
        }
        expressions.sort(function(a,b) {
            var order = Reflect.compare(a.line,b.line);
            if (order == 0) order = Reflect.compare(a.column,b.column);
            if (order == 0) order = Reflect.compare(a.endLine,b.endLine);
            if (order == 0) order = Reflect.compare(a.endColumn,b.endColumn);
            if (order == 0) order = Reflect.compare(a.kind,b.kind);
            if (order == 0) order = Reflect.compare(a.type,b.type);
            return order;
        });
        return {declarations:[for (d in declarations) if (d.file == null && d.name != "<expression>")
            {name:d.name,type:d.type,line:d.line,column:d.column}],expressions:expressions};
    }

    public function scopeAt(program:Array<Definition>,line:Int,column:Int):Dynamic {
        scopeLine = line;
        scopeColumn = column;
        check(program);
        if (inspectedScope == null) return {found:false, bindings:[]};
        moduleOwner = inspectedOwner;
        final names = [for (name in inspectedScope.keys()) name];
        names.sort(Reflect.compare);
        return {found:true,bindings:[for (name in names) {
            name:name, type:show(inspectedScope.get(name).type),
            schema:describe(inspectedScope.get(name).type)
        }]};
    }

    // Specialize a declared function against concrete argument types, using
    // exactly the same inference and unification as a regular Mira call.
    public function specialize(program:Array<Definition>,name:String,args:Array<Type>):Dynamic {
        prepare(program);
        final d = definitions.get(name);
        if (d == null || !d.isFunction()) throw new MiraError("Unknown Mira function " + name);
        origin = d.origin;
        moduleOwner = d.isExported ? null : d.modulePath;
        final type = declaration(name);
        final result = call(type,args);
        final signature:Type = FunctionType(args,result);
        return {name:name,type:show(signature),schema:describe(signature)};
    }

    function fresh():Type return Variable(nextId++);

    function fail(message:String):Dynamic {
        throw new MiraError("Type check: " + message, origin, "type_error");
    }

    function numericFailure(message:String,proof:NumericProof,?reason:String):Dynamic {
        final error = new MiraError("Type check: " + message, origin, "type_error");
        error.diagnostic.proof = proof == Violated ? "violated" : "unknown";
        error.diagnostic.reason = reason;
        throw error;
    }

    function prune(type:Type):Type {
        return switch (type) {
            case Variable(id) if (bindings.exists(id)):
                final value = prune(bindings.get(id));
                bindings.set(id, value);
                value;
            default: type;
        };
    }

    function occurs(id:Int, type:Type):Bool {
        return switch (prune(type)) {
            case Variable(other): id == other;
            case ListType(item) | ListRefinedType(item,_): occurs(id, item);
            case OpaqueType(_,arguments) | SumType(_,_,arguments) | SumReference(_,_,arguments) | ParametricNamedType(_,_,arguments): Lambda.exists(arguments,t -> occurs(id,t));
            case FunctionType(args, result): Lambda.exists(args, t -> occurs(id,t)) || occurs(id,result);
            case OptionalRecordType(required,optional):
                Lambda.exists(required,t -> occurs(id,t)) || Lambda.exists(optional,t -> occurs(id,t));
            case RecordType(fields, tail):
                var found = false;
                for (t in fields) if (occurs(id,t)) found = true;
                found || (tail != null && occurs(id,tail));
            default: false;
        };
    }

    function bind(id:Int, type:Type):Void {
        switch (prune(type)) {
            case Variable(other) if (id == other): return;
            default:
        }
        if (rigid.exists(id)) fail("Cannot specialize explicit type parameter " + show(Variable(id)) + " to " + show(type));
        if (occurs(id,type)) fail("infinite type");
        if (lacks.exists(id)) constrainRow(type,lacks.get(id));
        if (scalarEq.exists(id)) requireScalarEq(type);
        if (guiState.exists(id)) requireGuiState(type);
        bindings.set(id,type);
    }

    function unify(a:Type,b:Type):Void {
        final left = prune(a);
        final right = prune(b);
        switch [left,right] {
            case [Variable(id), Variable(other)] if (rigid.exists(id) && !rigid.exists(other)): bind(other,left);
            case [Variable(id), _]: bind(id,right);
            case [_, Variable(id)]: bind(id,left);
            case [OpaqueType(x,xs),NamedType(y,_)] | [NamedType(x,_),OpaqueType(y,xs)] if (x == y && xs.length == 0):
            case [OpaqueType(x,xs),OpaqueType(y,ys)]
                | [OpaqueType(x,xs),ParametricNamedType(y,_,ys)] | [ParametricNamedType(x,_,xs),OpaqueType(y,ys)]
                | [OpaqueType(x,xs),SumType(y,_,ys)] | [SumType(x,_,xs),OpaqueType(y,ys)]
                | [OpaqueType(x,xs),SumReference(y,_,ys)] | [SumReference(x,_,xs),OpaqueType(y,ys)]
                if (x == y && xs.length == ys.length):
                for (i in 0...xs.length) unify(xs[i],ys[i]);
            case [NamedType(x,_),NamedType(y,_)] if (x == y):
            case [SumType(x,_,xs),SumType(y,_,ys)] | [SumReference(x,_,xs),SumReference(y,_,ys)] | [SumType(x,_,xs),SumReference(y,_,ys)] | [SumReference(x,_,xs),SumType(y,_,ys)] | [ParametricNamedType(x,_,xs),ParametricNamedType(y,_,ys)] if (x == y && xs.length == ys.length):
                for (i in 0...xs.length) unify(xs[i],ys[i]);
            case [RefinedType(x,r),RefinedType(y,s)] if (r.equal(s)): unify(x,y);
            case [TextRefinedType(x,r),TextRefinedType(y,s)] if (r.equal(s)): unify(x,y);
            case [ListRefinedType(x,r),ListRefinedType(y,s)] if (r.equal(s)): unify(x,y);
            case [GrammarRefinedType(_,x),GrammarRefinedType(_,y)] if (x.equal(y)):
            case [StructuralType(_,x),StructuralType(_,y)]: unifyRecords(RecordType(x,null),RecordType(y,null));
            case [IntegerType,IntegerType] | [NumberType, NumberType] | [TextType,TextType] | [BooleanType,BooleanType]:
            case [ListType(x),ListType(y)]: unify(x,y);
            case [FunctionType(xs,x),FunctionType(ys,y)]:
                if (xs.length != ys.length) fail("function arity mismatch");
                for (i in 0...xs.length) unify(xs[i],ys[i]);
                unify(x,y);
            case [RecordType(_, _),RecordType(_, _)]: unifyRecords(left,right);
            case [OptionalRecordType(ar,ao),OptionalRecordType(br,bo)]:
                unifyRecords(RecordType(ar,null),RecordType(br,null));
                unifyRecords(RecordType(ao,null),RecordType(bo,null));
            default: fail("expected " + show(left) + ", got " + show(right));
        }
    }

    // Read through the substitution without path compression. Planning a
    // common type must not change bindings, including aliases.
    function peek(type:Type):Type {
        var current = type;
        while (true) switch (current) {
            case Variable(id) if (bindings.exists(id)): current = bindings.get(id);
            default: return current;
        }
    }

    // A common result type is not type identity. Recognize only concrete
    // primitive numbers; nominal and unresolved types never enter this join.
    function numericCommon(types:Array<Type>,?onWiden:Void->Void):Null<Type> {
        if (types.length == 0) return null;
        var number = false;
        var integer = false;
        for (type in types) switch (peek(type)) {
            case IntegerType: integer = true;
            case NumberType: number = true;
            default: return null;
        }
        if (onWiden != null && number && integer) onWiden();
        return number ? NumberType : IntegerType;
    }

    // Common shape traversal. The leaf strategy determines whether this is
    // a committed ordinary join or a read-only candidate search. No solver
    // mutation is performed by the traversal itself.
    function joinShape(types:Array<Type>,seed:Type,leaf:(Array<Type>,Type)->Type,?onWiden:Void->Void):Type {
        final numeric = numericCommon(types,onWiden);
        if (numeric != null) return numeric;
        if (types.length > 1) switch (peek(types[0])) {
            case ListType(_):
                final elements:Array<Type> = [];
                for (type in types) switch (peek(type)) {
                    case ListType(item): elements.push(item);
                    default: return leaf(types,seed);
                }
                return ListType(joinShape(elements,elements[0],leaf,onWiden));
            case RecordType(_,_):
                final shapes:Array<Map<String,Type>> = [];
                for (type in types) switch (peek(type)) {
                    case RecordType(_,_):
                        final shape = row(type,true);
                        if (shape.tail != null) return leaf(types,seed);
                        shapes.push(shape.fields);
                    default: return leaf(types,seed);
                }
                final keys = [for (key in shapes[0].keys()) key];
                keys.sort(Reflect.compare);
                for (shape in shapes) {
                    if (Lambda.count(shape) != keys.length) return leaf(types,seed);
                    for (key in keys) if (!shape.exists(key)) return leaf(types,seed);
                }
                final fields = new Map<String,Type>();
                for (key in keys) {
                    final alternatives = [for (shape in shapes) shape.get(key)];
                    fields.set(key,joinShape(alternatives,alternatives[0],leaf,onWiden));
                }
                return RecordType(fields,null);
            default:
        }
        return leaf(types,seed);
    }

    function joinResults(types:Array<Type>,expressions:Array<Expr>,seed:Type):Type {
        // This is the committed ordinary join: earlier leaf equalities can
        // resolve shared variables before the next leaf is classified.
        return joinShape(types,seed,function(alternatives,initial) {
            for (i in 0...alternatives.length) {
                if (expressions == null) unify(initial,alternatives[i]);
                else unifyAt(initial,alternatives[i],expressions[i]);
            }
            return initial;
        });
    }

    // Conservative proof of already established equality. Unlike unify,
    // this may decline unresolved variables and open rows; it never binds,
    // reveals a nominal representation, widens nominal arguments, or
    // invents a common refinement or function signature.
    function sameConcrete(a:Type,b:Type):Bool {
        function sameArguments(xs:Array<Type>,ys:Array<Type>):Bool {
            if (xs.length != ys.length) return false;
            for (i in 0...xs.length) if (!sameConcrete(xs[i],ys[i])) return false;
            return true;
        }
        function sameFields(xs:Map<String,Type>,ys:Map<String,Type>):Bool {
            if (Lambda.count(xs) != Lambda.count(ys)) return false;
            for (key => value in xs) if (!ys.exists(key) || !sameConcrete(value,ys.get(key))) return false;
            return true;
        }
        return switch [peek(a),peek(b)] {
            case [IntegerType,IntegerType] | [NumberType,NumberType] | [TextType,TextType] | [BooleanType,BooleanType]: true;
            case [NamedType(x,_),NamedType(y,_)]: x == y;
            case [OpaqueType(x,xs),OpaqueType(y,ys)]
                | [ParametricNamedType(x,_,xs),ParametricNamedType(y,_,ys)]
                | [SumType(x,_,xs),SumType(y,_,ys)]
                | [SumReference(x,_,xs),SumReference(y,_,ys)]
                | [SumType(x,_,xs),SumReference(y,_,ys)]
                | [SumReference(x,_,xs),SumType(y,_,ys)]:
                x == y && sameArguments(xs,ys);
            case [RefinedType(x,r),RefinedType(y,s)] | [ListRefinedType(x,r),ListRefinedType(y,s)]:
                r.equal(s) && sameConcrete(x,y);
            case [TextRefinedType(x,r),TextRefinedType(y,s)]: r.equal(s) && sameConcrete(x,y);
            case [GrammarRefinedType(_,x),GrammarRefinedType(_,y)]: x.equal(y);
            case [ListType(x),ListType(y)]: sameConcrete(x,y);
            case [FunctionType(xs,x),FunctionType(ys,y)]: sameArguments(xs,ys) && sameConcrete(x,y);
            case [RecordType(_,_),RecordType(_,_)]: 
                final x = row(a,true);
                final y = row(b,true);
                x.tail == null && y.tail == null && sameFields(x.fields,y.fields);
            case [OptionalRecordType(ar,ao),OptionalRecordType(br,bo)]:
                sameFields(ar,br) && sameFields(ao,bo);
            default: false;
        };
    }

    // A local witness for ordinary flexible leaves. Aliases represent
    // equalities; concrete leaf anchors are upper bounds for the actual
    // flexible variable. Only primitive numeric upper bounds may differ.
    // No checker binding or proof fact is mutated while planning.
    function covariantJoinCandidate(types:Array<Type>,root:Int):Null<CovariantJoinPlan> {
        var widened = false;
        var established = true;
        var evidence:Null<Map<Int,JoinLeafEvidence>> = null;
        function flexible(id:Int):Bool return id != root && !rigid.exists(id)
            && !lacks.exists(id) && !scalarEq.exists(id) && !guiState.exists(id);
        function component(id:Int):JoinLeafEvidence {
            if (evidence == null) evidence = new Map<Int,JoinLeafEvidence>();
            var item = evidence.get(id);
            if (item == null) {
                item = {parent:id,upper:null,mixedNumeric:false};
                evidence.set(id,item);
            }
            while (item.parent != id) {
                id = item.parent;
                item = evidence.get(id);
            }
            return item;
        }
        // The least common result is a join; a shared input must instead
        // satisfy EVERY upper bound. Integer is the tighter numeric bound.
        // For all other concrete types retain exact equality.
        function addUpper(item:JoinLeafEvidence,bound:Type):Bool {
            if (!sameConcrete(bound,bound)) return false;
            if (item.upper == null) {
                item.upper = bound;
                return true;
            }
            return switch [item.upper,bound] {
                case [IntegerType,NumberType] | [NumberType,IntegerType]:
                    item.upper = IntegerType;
                    item.mixedNumeric = true;
                    widened = true;
                    true;
                default: sameConcrete(item.upper,bound);
            };
        }
        function relate(a:Type,b:Type):Bool {
            final x = peek(a);
            final y = peek(b);
            return switch [x,y] {
                case [Variable(i),Variable(j)] if (flexible(i) && flexible(j)):
                    final left = component(i);
                    final right = component(j);
                    if (left.parent == right.parent) true else {
                        final keep = left.parent < right.parent ? left : right;
                        final drop = left.parent < right.parent ? right : left;
                        if (drop.upper != null && !addUpper(keep,drop.upper)) false else {
                            keep.mixedNumeric = keep.mixedNumeric || drop.mixedNumeric;
                            drop.parent = keep.parent;
                            true;
                        }
                    }
                case [Variable(i),_] if (flexible(i)): addUpper(component(i),y);
                case [_,Variable(j)] if (flexible(j)): addUpper(component(j),x);
                default: sameConcrete(x,y);
            }
        }
        function noteWiden():Void { widened = true; }
        function leaf(alternatives:Array<Type>,seed:Type):Type {
            if (!established) return seed;
            final unknown:Array<Type> = [];
            final known:Array<Type> = [];
            for (type in alternatives) switch (peek(type)) {
                case Variable(id) if (flexible(id)): unknown.push(peek(type));
                default: known.push(type);
            }
            if (unknown.length == 0) {
                for (type in alternatives) if (!sameConcrete(seed,type)) established = false;
                return seed;
            }
            final anchor = known.length == 0 ? unknown[0]
                : known.length == 1 ? known[0] : joinShape(known,known[0],leaf,noteWiden);
            for (type in unknown) if (!relate(type,anchor)) established = false;
            return anchor;
        }
        // Materialize the proposed result with each leaf's own upper bound.
        // Alias-only leaves resolve through the local component.
        function materialize(type:Type):Type {
            final value = peek(type);
            return switch (value) {
                case Variable(id) if (evidence != null && evidence.exists(id)):
                    final item = component(id);
                    item.upper == null ? Variable(item.parent) : item.upper;
                case ListType(item): ListType(materialize(item));
                case RecordType(fields,null): RecordType([for (key => field in fields) key => materialize(field)],null);
                default: value;
            }
        }
        final candidate = joinShape(types,types[0],leaf,noteWiden);
        if (!widened || !established) return null;
        // Only mixed numeric components require an explicit commitment before
        // ordinary acceptance: otherwise visiting a Number field first can
        // specialize a shared actual variable too widely. Other evidence is
        // still realized by the ordinary solver, as before.
        var narrow:Null<Array<Int>> = null;
        if (evidence != null) for (id in evidence.keys()) if (component(id).mixedNumeric) {
            if (narrow == null) narrow = [];
            narrow.push(id);
        }
        if (narrow != null) narrow.sort((a,b) -> a - b);
        return {type:evidence == null ? candidate : materialize(candidate),narrow:narrow};
    }

    // Equality is symmetric; passing a subtype to a consumer is directional.
    // Named data have closed representations, not inheritance of behavior.
    function representation(type:Type):Type {
        final visible = visibility.reveal(prune(type),moduleOwner);
        return switch (visible) {
            case NamedType(_,base) | ParametricNamedType(_,base,_) | RefinedType(base,_) | TextRefinedType(base,_) | ListRefinedType(base,_): representation(base);
            case GrammarRefinedType(_,_): TextType;
            default: visible;
        };
    }

    // Narrow, directional compatibility for immutable shapes. Do not reveal
    // nominal identities or relax unification of row tails and type arguments.
    function acceptNumericShape(expected:Type,actual:Type):Void {
        final wanted = prune(expected);
        final given = prune(actual);
        switch [wanted,given] {
            case [NumberType,IntegerType]:
            case [ListType(x),ListType(y)]: acceptNumericShape(x,y);
            case [RecordType(_,_),RecordType(_,_)]: unifyRecords(wanted,given,true);
            case [FunctionType(xs,x),FunctionType(ys,y)]:
                if (xs.length != ys.length) fail("function arity mismatch");
                for (i in 0...xs.length) acceptNumericShape(ys[i],xs[i]);
                acceptNumericShape(x,y);
            default: unify(wanted,given);
        }
    }

    function accept(expected:Type,actual:Type):Void {
        final wanted = visibility.reveal(prune(expected),moduleOwner);
        final given = visibility.reveal(prune(actual),moduleOwner);
        switch [wanted,given] {
            case [Variable(_),_] | [_,Variable(_)]: unify(wanted,given);
            case [NamedType(x,_),NamedType(y,_)] if (x == y):
            case [ParametricNamedType(x,_,_),ParametricNamedType(y,_,_)] if (x == y): unify(wanted,given);
            case [NumberType,IntegerType]:
            case [StructuralType(_,fields),_]: acceptShape(fields,given);
            case [OptionalRecordType(required,optional),_]: acceptOptionalRecord(required,optional,given);
            case [RefinedType(base,range),_]:
                prove(range,given,null);
                accept(base,given);
            case [TextRefinedType(base,choices),_]:
                proveText(choices,given,null);
                accept(base,given);
            case [ListRefinedType(base,length),_]:
                accept(base,given);
                proveLength(length,given,null);
            case [_,ListRefinedType(base,_)]: accept(wanted,base);
            case [GrammarRefinedType(_,machine),_]:
                proveGrammar(machine,given,null);
            case [_,GrammarRefinedType(_,_)]: accept(wanted,TextType);
            case [_,NamedType(_,base)] | [_,ParametricNamedType(_,base,_)] | [_,RefinedType(base,_)] | [_,TextRefinedType(base,_)]: accept(wanted,base);
            case [ListType(x),ListType(y)]: accept(x,y);
            case [RecordType(_,_),RecordType(_,_)]: unifyRecords(wanted,given,true);
            case [FunctionType(_,_),FunctionType(_,_)]: acceptNumericShape(wanted,given);
            default: unify(wanted,given);
        }
    }

    // The outer record identity is irrelevant, but the field types are not.
    // Only known fields establish compatibility; an unknown row is not proof
    // of the presence of a missing field. Extra fields are never removed.
    function acceptShape(required:Map<String,Type>,actual:Type):Void {
        final available = switch (representation(actual)) {
            case StructuralType(_,fields): fields;
            case RecordType(_,_): row(representation(actual)).fields;
            case OptionalRecordType(required,_): required;
            default: fail("structural projection requires a record, got " + show(actual));
        };
        final keys = [for (key in required.keys()) key];
        keys.sort(Reflect.compare);
        for (key in keys) {
            if (!available.exists(key)) fail("missing record field " + key);
            accept(required.get(key),available.get(key));
        }
    }

    // Directional assignment to a closed schema. A possibly absent field
    // is never evidence of a required field. Unknown rows cannot prove that
    // no extra keys are present. Only directional numeric shape compatibility is added.
    function acceptOptionalRecord(required:Map<String,Type>,optional:Map<String,Type>,actual:Type):Void {
        final shape = representation(actual);
        final present:Map<String,Type> = switch (shape) {
            case RecordType(_,_):
                final r = row(shape);
                if (r.tail != null) fail("Optional record schema requires a known closed record");
                r.fields;
            case OptionalRecordType(fields,_): fields;
            default: fail("Optional record schema requires a known closed record");
        };
        final maybe = switch (shape) {
            case OptionalRecordType(_,fields): fields;
            default: new Map<String,Type>();
        };
        final requiredKeys = [for (key in required.keys()) key];
        requiredKeys.sort(Reflect.compare);
        for (key in requiredKeys)
            if (!present.exists(key)) fail("missing required record field " + key);
        final keys = [for (key in present.keys()) key].concat([for (key in maybe.keys()) key]);
        keys.sort(Reflect.compare);
        for (key in keys) {
            final expected = required.exists(key) ? required.get(key) : optional.get(key);
            if (expected == null) fail("unknown record field " + key);
            acceptNumericShape(expected,present.exists(key) ? present.get(key) : maybe.get(key));
        }
    }

    // An explicit typed declaration introduces a nominal identity. A sibling
    // is never silently rebranded; the immediate base must be compatible.
    // At an explicit annotation the expected type and the supplied value
    // have independently known source locations. Infer the value first;
    // only a failure of construction itself gets the related value range.
    function constructAnnotated(expected:Type,actual:Type,expr:Expr):Void {
        try {
            construct(expected,actual,expr);
        } catch (error:MiraError) {
            final valueOrigin = origins.get(expr);
            if (valueOrigin != null && error.diagnostic.code == "type_error")
                error.addRelated("value",valueOrigin);
            throw error;
        }
    }

    function construct(expected:Type,actual:Type,?expr:Expr):Void {
        final wanted = visibility.reveal(prune(expected),moduleOwner);
        final given = visibility.reveal(prune(actual),moduleOwner);
        switch (wanted) {
            case ParametricNamedType(_,base,_):
                // Explicit construction brands a raw representation, not a sibling.
                if (nominalName(given) == null) construct(base,given,expr);
                else accept(wanted,given);
            case NamedType(name,base):
                switch (given) {
                    case Variable(_): unify(base,given);
                    default:
                        final identity = nominalName(given);
                        if (identity == null || ancestor(wanted,identity) && !ancestor(given,name))
                            construct(base,given,expr);
                        else accept(wanted,given);
                }
            case RefinedType(base,range):
                switch (given) {
                    case Variable(_): unify(wanted,given);
                    default:
                        construct(base,given,expr);
                        prove(range,given,expr);
                }
            case ListRefinedType(base,length):
                accept(base,given);
                proveLength(length,given,expr);
            case GrammarRefinedType(_,machine):
                accept(TextType,given);
                proveGrammar(machine,given,expr);
            case TextRefinedType(base,choices):
                switch (given) {
                    case Variable(_): unify(wanted,given);
                    default:
                        construct(base,given,expr);
                        proveText(choices,given,expr);
                }
            case IntegerType:
                if (!NumericRange.integerType(given) && (expr == null || !integers.exists(expr))) {
                    switch (given) {
                        case Variable(_): unify(wanted,given);
                        default: proveInteger(given,expr);
                    }
                }
            default: accept(wanted,given);
        }
    }

    // Only explicit construction sites have an expression. Do not silently
    // validate arguments at call sites or accept unchecked intermediate math.
    function guardFor(expr:Null<Expr>,integer:Bool):Null<NumericGuard> {
        if (guards == null || expr == null) return null;
        final eligible = switch (expr) {
            case Name(_) | HostRef(_) | FieldGet(_,_) | Call(_,_) | HostCall(_,_) | Apply(_,_): true;
            case Binary(op,left,right):
                // A single operation whose inputs are statically portable.
                // For Integer only exact integer +,-,* (until range overflow)
                // are supported; reject uncertain divisibility or precision loss.
                final a = ranges.get(left);
                final b = ranges.get(right);
                a != null && b != null
                    && (integer
                        ? integers.exists(left) && integers.exists(right) && ["+","-","*"].indexOf(op) >= 0
                        : NumericRange.arithmeticBounds(op,a,b) != null);
            default: false;
        };
        if (!eligible) return null;
        if (!guards.exists(expr)) guards.set(expr,new NumericGuard());
        return guards.get(expr);
    }

    function proveInteger(actual:Type,expr:Null<Expr>):Void {
        final known = NumericRange.ofType(prune(actual));
        if (known == null) {
            fail("expected Integer, got " + show(actual));
            return;
        }
        final fact = expr == null ? null : ranges.get(expr);
        final wide = expr == null ? null : wideObservations.get(expr);
        final domain = NumericRange.integers();
        for (candidate in [known,fact,wide]) {
            if (candidate == null) continue;
            if (candidate.proof(domain) == Violated)
                numericFailure("Integer overflow: result outside portable domain",Violated,"integer_overflow");
            if (candidate.portable() && candidate.integerHull().empty())
                numericFailure("Integer violated: no integral value in inferred interval",Violated,"integer_fractional");
        }
        final guard = guardFor(expr,true);
        if (guard != null) { guard.integer = true; return; }
        numericFailure("Integer not statically proven",Unknown,"integer_unproven");
    }

    function prove(range:NumericRange,actual:Type,expr:Null<Expr>):Void {
        final known = NumericRange.ofType(prune(actual));
        final fact = expr == null ? null : ranges.get(expr);
        // Only portable facts may establish success. Wide observations
        // may establish a definite violation at this construction boundary.
        for (candidate in [known,fact]) if (candidate != null && candidate.proof(range) == Proven) return;
        final wide = expr == null ? null : wideObservations.get(expr);
        for (candidate in [known,fact,wide]) {
            if (candidate != null && candidate.proof(range) == Violated)
                numericFailure("refinement violated: " + range.predicate() + ", inferred " + candidate.predicate(),Violated,"refinement_disjoint");
        }
        final guard = guardFor(expr,false);
        if (guard != null) { guard.requireRange(range); return; }
        numericFailure("refinement not statically proven: " + range.predicate(),Unknown,"refinement_unproven");
    }

    function collectionInput(type:Type):Type {
        final visible = visibility.reveal(prune(type),moduleOwner);
        return ListLengths.ofType(visible) != null ? representation(visible) : type;
    }

    function proveLength(required:NumericRange,actual:Type,expr:Null<Expr>):Void {
        final known = ListLengths.ofType(visibility.reveal(prune(actual),moduleOwner));
        final fact = expr == null ? null : lengthFacts.get(expr);
        for (candidate in [known,fact,ListLengths.domain()]) if (candidate != null && candidate.proof(required) == Proven) return;
        for (candidate in [known,fact]) if (candidate != null && candidate.proof(required) == Violated)
            numericFailure("list cardinality refinement violated: " + ListLengths.predicate(required),Violated,"cardinality_disjoint");
        numericFailure("list cardinality refinement not statically proven: " + ListLengths.predicate(required) + "; use validate:as:",Unknown,"cardinality_unproven");
    }

    function proveGrammar(machine:mira.grammar.GrammarMachine,actual:Type,expr:Null<Expr>):Void {
        final existing = mira.grammar.GrammarMachine.ofType(visibility.reveal(prune(actual),moduleOwner));
        if (existing != null && existing.equal(machine)) return;
        final declared = TextChoices.ofType(visibility.reveal(prune(actual),moduleOwner));
        final fact = expr == null ? null : textFacts.get(expr);
        for (candidate in [declared,fact]) if (candidate != null) {
            if (Lambda.foreach(candidate.values,machine.matches)) return;
            if (!Lambda.exists(candidate.values,machine.matches))
                numericFailure("grammar refinement violated",Violated,"grammar_refinement_disjoint");
        }
        numericFailure("grammar refinement not statically proven; use validate:as:",Unknown,"grammar_refinement_unproven");
    }

    function proveText(required:TextChoices,actual:Type,expr:Null<Expr>):Void {
        final declared = TextChoices.ofType(visibility.reveal(prune(actual),moduleOwner));
        final fact = expr == null ? null : textFacts.get(expr);
        for (candidate in [declared,fact]) if (candidate != null && candidate.proof(required) == Proven) return;
        for (candidate in [declared,fact]) if (candidate != null && candidate.proof(required) == Violated)
            numericFailure("text refinement violated: " + required.predicate(),Violated,"text_refinement_disjoint");
        numericFailure("text refinement not statically proven: " + required.predicate() + "; use validate:as:",Unknown,"text_refinement_unproven");
    }

    function nominalName(type:Type):Null<String> return switch (prune(type)) {
        case OpaqueType(name,_) | NamedType(name,_) | SumType(name,_,_) | SumReference(name,_,_) | ParametricNamedType(name,_,_): name;
        case RefinedType(base,_) | TextRefinedType(base,_): nominalName(base);
        default: null;
    };

    function ancestor(type:Type,name:String):Bool return switch (prune(type)) {
        case NamedType(n,base): n == name || ancestor(base,name);
        case OpaqueType(n,_) | SumType(n,_,_) | SumReference(n,_,_) | ParametricNamedType(n,_,_): n == name;
        case RefinedType(base,_) | TextRefinedType(base,_): ancestor(base,name);
        default: false;
    };

    // Row variables carry a set of labels that must be absent. Propagate
    // restrictions through variable aliases and concrete extensions.
    function constrainRow(type:Type, forbidden:Map<String,Bool>):Void {
        switch (prune(type)) {
            case Variable(id):
                if (rigid.exists(id)) fail("Explicit type parameter cannot be constrained to a record row");
                if (scalarEq.exists(id)) fail("scalar equality cannot constrain a record row");
                if (!lacks.exists(id)) lacks.set(id,new Map<String,Bool>());
                final current = lacks.get(id);
                for (key in forbidden.keys()) current.set(key,true);
            case RecordType(fields,tail):
                final next = forbidden.copy();
                for (key in fields.keys()) {
                    if (next.exists(key)) fail("duplicate record row field " + key);
                    next.set(key,true);
                }
                if (tail != null) constrainRow(tail,next);
            default: fail("expected a record row");
        }
    }

    function recordType(fields:Map<String,Type>,tail:Null<Type>):Type {
        if (tail != null) {
            final forbidden = new Map<String,Bool>();
            for (key in fields.keys()) forbidden.set(key,true);
            constrainRow(tail,forbidden);
        }
        return RecordType(fields,tail);
    }

    // Flatten row extensions before comparison. A projection introduces an open
    // row, while a record literal closes it. Shared fields must agree.
    function row(type:Type,?readOnly:Bool = false):{fields:Map<String,Type>,tail:Null<Type>} {
        // A closed immutable row can be borrowed by read-only consumers.
        // The default path still copies for callers that edit a row.
        if (readOnly) switch (peek(type)) {
            case RecordType(fields,null): return {fields:fields,tail:null};
            default:
        }
        final fields = new Map<String,Type>();
        var current:Null<Type> = type;
        while (current != null) {
            switch (readOnly ? peek(current) : prune(current)) {
                case RecordType(part,tail):
                    for (key => value in part) {
                        if (fields.exists(key)) fail("duplicate record row field " + key);
                        fields.set(key,value);
                    }
                    current = tail;
                case Variable(_): return {fields:fields,tail:readOnly ? peek(current) : prune(current)};
                default: return fail("invalid record row");
            }
        }
        return {fields:fields,tail:null};
    }

    function unifyRecords(a:Type,b:Type,?directional:Bool = false):Void {
        final x = row(a,true);
        final y = row(b,true);
        final onlyX = new Map<String,Type>();
        final onlyY = new Map<String,Type>();
        for (key => value in x.fields) {
            if (y.fields.exists(key)) {
                if (directional) acceptNumericShape(value,y.fields.get(key));
                else unify(value,y.fields.get(key));
            } else onlyX.set(key,value);
        }
        for (key => value in y.fields) if (!x.fields.exists(key)) onlyY.set(key,value);
        final missingX = [for (key in onlyX.keys()) key];
        final missingY = [for (key in onlyY.keys()) key];
        missingX.sort(Reflect.compare);
        missingY.sort(Reflect.compare);
        if (x.tail == null && missingY.length > 0) fail("missing record field " + missingY[0]);
        if (y.tail == null && missingX.length > 0) fail("missing record field " + missingX[0]);
        if (x.tail == null && y.tail == null) return;
        if (x.tail == null) {
            unify(y.tail,recordType(onlyX,null));
        } else if (y.tail == null) {
            unify(x.tail,recordType(onlyY,null));
        } else if (missingX.length == 0 && missingY.length == 0) {
            unify(x.tail,y.tail);
        } else {
            // Sharing a tail while demanding distinct extra fields is cyclic.
            switch [prune(x.tail),prune(y.tail)] {
                case [Variable(i),Variable(j)] if (i == j): fail("incompatible record rows");
                default:
            }
            final shared = fresh();
            unify(x.tail,recordType(onlyY,shared));
            unify(y.tail,recordType(onlyX,shared));
        }
    }

    // All free variables of a completed top-level definition are generalized.
    // Recursive components are generalized only after checking every member.
    function instantiate(type:Type, ?variables:Map<Int,Type>, ?quantified:Map<Int,Bool>):Type {
        final seen = variables == null ? new Map<Int,Type>() : variables;
        return switch (prune(type)) {
            case Variable(id) if (quantified != null && !quantified.exists(id)): Variable(id);
            case Variable(id):
                if (!seen.exists(id)) {
                    final copy = fresh();
                    if (lacks.exists(id)) constrainRow(copy,lacks.get(id));
                    if (scalarEq.exists(id)) requireScalarEq(copy);
                    if (guiState.exists(id)) requireGuiState(copy);
                    seen.set(id,copy);
                }
                seen.get(id);
            case OpaqueType(name,args): OpaqueType(name,[for (a in args) instantiate(a,seen,quantified)]);
            case ListType(item): ListType(instantiate(item,seen,quantified));
            case ListRefinedType(base,length): ListRefinedType(instantiate(base,seen,quantified),length);
            case ParametricNamedType(name,base,arguments):
                ParametricNamedType(name,instantiate(base,seen,quantified),[for (argument in arguments) instantiate(argument,seen,quantified)]);
            case SumReference(name,template,arguments):
                SumReference(name,template,[for (argument in arguments) instantiate(argument,seen,quantified)]);
            case SumType(name,alternatives,arguments):
                SumType(name,[for (tag => payload in alternatives) tag => payload == null ? null : instantiate(payload,seen,quantified)],
                    [for (argument in arguments) instantiate(argument,seen,quantified)]);
            case FunctionType(args,result): FunctionType([for (a in args) instantiate(a,seen,quantified)],instantiate(result,seen,quantified));
            case OptionalRecordType(required,optional):
                OptionalRecordType([for (key => value in required) key => instantiate(value,seen,quantified)],
                    [for (key => value in optional) key => instantiate(value,seen,quantified)]);
            case RecordType(fields,tail):
                final r = row(type);
                recordType([for (key => value in r.fields) key => instantiate(value,seen,quantified)],
                    r.tail == null ? null : instantiate(r.tail,seen,quantified));
            default: prune(type);
        };
    }

    function free(type:Type, found:Map<Int,Bool>):Void {
        switch (prune(type)) {
            case Variable(id): found.set(id,true);
            case ListType(item) | ListRefinedType(item,_): free(item,found);
            case OpaqueType(_,arguments) | SumType(_,_,arguments) | SumReference(_,_,arguments) | ParametricNamedType(_,_,arguments): for (argument in arguments) free(argument,found);
            case FunctionType(args,result):
                for (arg in args) free(arg,found);
                free(result,found);
            case OptionalRecordType(required,optional):
                for (value in required) free(value,found);
                for (value in optional) free(value,found);
            case RecordType(fields,tail):
                for (value in fields) free(value,found);
                if (tail != null) free(tail,found);
            default:
        }
    }

    function mono(type:Type,?present:Array<String>,?textChoices:TextChoices,?length:NumericRange):LocalScheme return {type:type, quantified:new Map<Int,Bool>(), narrowed:null, present:present,textChoices:textChoices,length:length};

    // Value restriction: generalize only non-expansive local initializers.
    // In particular a call might eventually perform an external effect.
    function isValue(expr:Expr):Bool {
        return switch (expr) {
            case Numeric(_) | Text(_) | BooleanLiteral(_) | Name(_) | Block(_,_) | FieldAccessor(_) | FieldSection(_): true;
            case Sequence(items) | Record(_,items): Lambda.foreach(items,isValue);
            default: false;
        };
    }

    // Preserve proved portable intervals for immutable integer bindings only.
    function integerBindingRange(type:Type,expr:Expr):Null<NumericRange> {
        return NumericRange.integerType(prune(type)) && integers.exists(expr) ? ranges.get(expr) : null;
    }

    function localScheme(expr:Expr,type:Type,scope:Map<String,LocalScheme>):LocalScheme {
        final scheme = mono(type,presentFields.get(expr),textFacts.get(expr),lengthFacts.get(expr));
        scheme.narrowed = integerBindingRange(type,expr);
        if (!isValue(expr)) return scheme;
        final excluded = new Map<Int,Bool>();
        for (binding in scope) {
            final vars = new Map<Int,Bool>();
            free(binding.type,vars);
            for (id in vars.keys()) if (!binding.quantified.exists(id)) excluded.set(id,true);
        }
        // Recursive group placeholders must stay monomorphic inside the group.
        for (pending in active) free(pending,excluded);
        free(type,scheme.quantified);
        for (id in excluded.keys()) scheme.quantified.remove(id);
        return scheme;
    }

    function checkGroup(group:Array<String>,recursive:Bool):Void {
        // A cyclic global value would require recursive initialization semantics,
        // which neither Mira emitter currently promises.
        for (name in group) {
            final d = definitions.get(name);
            origin = d.origin;
            moduleOwner = d.modulePath;
            if (recursive && !d.isFunction()) fail("recursive value dependency not supported: " + name);
            if (d.guiPrimitive) {
                final signature = GuiTypes.signature(name,fresh,requireScalarEq,requireGuiState,d.parameterAnnotations);
                if (signature == null) fail("Unknown checked GUI primitive " + name);
                active.set(name,signature);
                continue;
            }
            if (d.isAbstractContract || d.isExtern()) {
                final signature:Type = d.isFunction() ? FunctionType([for (a in d.parameterAnnotations) a],d.resultAnnotation) : d.resultAnnotation;
                active.set(name,instantiate(signature));
                continue;
            }
            // Each synthesized constructor gets its own fresh template instance.
            final constructor:Null<Type> = switch (d.body) {
                case Variant(template,tag,_):
                    final sum = instantiate(template);
                    switch (sum) {
                        case SumType(_,alternatives,_):
                            final payload = alternatives.get(tag);
                            payload == null ? sum : FunctionType([payload],sum);
                        default: fail("Expected sum constructor type");
                    }
                default: null;
            };
            if (constructor != null) {
                active.set(name,constructor);
                continue;
            }
            if (d.typeParameters.length > 0) {
                if (recursive) fail("Recursive explicitly generic functions are not yet supported");
                final slots = new Map<Int,Type>();
                for (i in 0...d.typeParameters.length) {
                    final id = nextId++;
                    rigid.set(id,true);
                    slots.set(-i-1,Variable(id));
                }
                final signature:Type = FunctionType([for (a in d.parameterAnnotations) a],d.resultAnnotation);
                active.set(name,instantiate(signature,slots));
                continue;
            }
            final result:Type = d.resultAnnotation == null ? fresh() : d.resultAnnotation;
            final placeholder:Type = d.isFunction()
                ? FunctionType([for (i in 0...d.parameters.length)
                    i < d.parameterAnnotations.length && d.parameterAnnotations[i] != null
                        ? d.parameterAnnotations[i] : fresh()],result) : result;
            active.set(name,placeholder);
        }
        for (name in group) {
            final d = definitions.get(name);
            origin = d.origin;
            moduleOwner = d.modulePath;
            if (d.guiPrimitive || d.isAbstractContract || d.isExtern()) continue; // verified ABI or explicit contract
            final scope = new Map<String,LocalScheme>();
            final params:Array<Type> = switch (active.get(name)) {
                case FunctionType(args,_) if (d.isFunction()): args;
                default: [];
            };
            for (i in 0...params.length) scope.set(d.parameters[i],mono(params[i]));
            final context:Null<Type> = d.resultAnnotation == null ? null : switch (active.get(name)) {
                case FunctionType(_,result) if (d.isFunction()): result;
                default: active.get(name);
            };
            final body = infer(d.body,scope,context);
            final type:Type = d.isFunction() ? FunctionType(params,body) : body;
            if (d.resultAnnotationOrigin != null) origin = d.resultAnnotationOrigin;
            if (d.resultAnnotation != null) {
                final expected = switch (active.get(name)) {
                    case FunctionType(_,result) if (d.isFunction()): result;
                    default: active.get(name);
                };
                constructAnnotated(expected,body,d.body);
            } else unify(active.get(name),type);
            if (!d.isFunction() && presentFields.exists(d.body)) globalPresence.set(name,presentFields.get(d.body));
            if (!d.isFunction() && textFacts.exists(d.body)) globalTextFacts.set(name,textFacts.get(d.body));
            if (!d.isFunction() && lengthFacts.exists(d.body)) globalLengths.set(name,lengthFacts.get(d.body));
            if (!d.isFunction()) {
                final range = integerBindingRange(active.get(name),d.body);
                if (range != null) globalIntegerRanges.set(name,range);
            }
        }
        for (name in group) {
            inferred.set(name,active.get(name));
            active.remove(name);
        }
    }

    function declaration(name:String):Type {
        if (active.exists(name)) return active.get(name);
        if (inferred.exists(name)) return visibility.view(instantiate(inferred.get(name)),moduleOwner,prune);
        return fail("unknown declaration " + name);
    }

    function hostType(name:String):Type {
        if (hasGui && name == "render" && host.callables.indexOf(name) >= 0 && !host.types.exists(name))
            return GuiTypes.renderType();
        // Explicit GUI capability; only a static root-state View.
        if (hasGui && name == "native slot:" && host.selectors.indexOf(name) >= 0 && !host.types.exists(name))
            return FunctionType([TextType],GuiTypes.view(GuiTypes.root()));
        if (!host.types.exists(name)) return fail("host type signature required: " + name);
        // Each reference instantiates the immutable host template independently.
        // Manifest variable IDs are negative; inference allocates nonnegative IDs.
        return instantiate(host.types.get(name));
    }

    function projection(record:Type,key:String):Type {
        switch (representation(record)) {
            case StructuralType(_,fields):
                if (!fields.exists(key)) return fail("missing record field " + key);
                return fields.get(key);
            case OptionalRecordType(required,optional):
                if (optional.exists(key)) return fail("optional record field may be absent: " + key);
                if (!required.exists(key)) return fail("missing record field " + key);
                return required.get(key);
            default:
                final value = fresh();
                unify(representation(record),recordType([key => value],fresh()));
                return value;
        }
    }

    // Collect numeric constraints before binding shared, still-free
    // parameters. +1: expected accepts actual; -1: reversed; 0: exact.
    // Nominal arguments remain invariant; we only solve their unknowns.
    function constrainNumericArguments(parameters:Array<Type>,args:Array<Type>):Void {
        final groups = new Map<Int,Array<{type:Type,variance:Int}>>();
        function collect(expected:Type,actual:Type,variance:Int):Void {
            final wanted = prune(expected);
            final given = prune(actual);
            switch [wanted,given] {
                case [Variable(id),_] if (!rigid.exists(id)):
                    switch (given) {
                        case Variable(other) if (!rigid.exists(other)):
                            // The ordinary pass will relate free variables.
                        default:
                            if (!groups.exists(id)) groups.set(id,[]);
                            groups.get(id).push({type:given,variance:variance});
                    }
                case [ListType(x),ListType(y)]: collect(x,y,variance);
                case [FunctionType(xs,x),FunctionType(ys,y)] if (xs.length == ys.length):
                    for (i in 0...xs.length) collect(xs[i],ys[i],-variance);
                    collect(x,y,variance);
                case [OpaqueType(x,xs),OpaqueType(y,ys)]
                    | [SumType(x,_,xs),SumType(y,_,ys)]
                    | [SumReference(x,_,xs),SumReference(y,_,ys)]
                    | [SumType(x,_,xs),SumReference(y,_,ys)]
                    | [SumReference(x,_,xs),SumType(y,_,ys)]
                    | [ParametricNamedType(x,_,xs),ParametricNamedType(y,_,ys)]
                    if (x == y && xs.length == ys.length):
                    for (i in 0...xs.length) collect(xs[i],ys[i],0);
                default:
            }
        }
        for (i in 0...parameters.length) collect(parameters[i],args[i],1);
        for (id => constraints in groups) {
            if (bindings.exists(id)) continue;
            // A structural invariant anchor is an equality constraint, not
            // a widening of an already constructed nominal value.
            // Ordinary acceptance still checks ALL the other constraints.
            if (constraints.length > 1) {
                var anchor:Null<Type> = null;
                for (c in constraints) if (c.variance == 0) switch (prune(c.type)) {
                    case RecordType(_,_) | OptionalRecordType(_,_) | ListType(_) if (!occurs(id,c.type)):
                        if (anchor == null) anchor = c.type;
                    default:
                }
                if (anchor != null) {
                    bind(id,anchor);
                    continue;
                }
            }
            final types = [for (c in constraints) peek(c.type)];
            // Only lower bounds: the least common closed shape can be chosen
            // when its leaf equalities and upper bounds are proved. Mixed variance
            // and nominal equality anchors continue through the old solver.
            if (constraints.length > 1 && Lambda.foreach(constraints,c -> c.variance > 0)) {
                final candidate = covariantJoinCandidate(types,id);
                if (candidate != null) {
                    bind(id,candidate.type);
                    // The complete local candidate is now selected; use the
                    // normal unifier to commit its tighter shared inputs.
                    // All arguments still go through ordinary acceptance.
                    if (candidate.narrow != null) for (leaf in candidate.narrow)
                        unify(Variable(leaf),IntegerType);
                    continue;
                }
            }
            if (numericCommon(types) != NumberType || !Lambda.exists(types,type -> type == IntegerType)) continue;
            function valid(candidate:Type):Bool {
                return Lambda.foreach(constraints,c -> c.type == candidate
                    || (c.variance > 0 && candidate == NumberType && c.type == IntegerType)
                    || (c.variance < 0 && candidate == IntegerType && c.type == NumberType));
            }
            if (valid(IntegerType)) bind(id,IntegerType);
            else if (valid(NumberType)) bind(id,NumberType);
            // Conflicts remain errors in the ordinary compatibility pass.
        }
    }

    // Context may select numeric arguments of a freshly instantiated generic
    // producer, but never changes the type of an existing nominal value.
    function nominalArguments(type:Type):Null<Array<Type>> return switch (prune(type)) {
        case OpaqueType(_,args) | SumType(_,_,args) | SumReference(_,_,args) | ParametricNamedType(_,_,args): args;
        default: null;
    };

    function seedNumericContext(result:Type,context:Type,first:Int,?anchored:Bool = false):Void {
        final inferred = prune(result);
        final expected = prune(context);
        switch [inferred,expected] {
            case [Variable(id),NumberType] if (anchored && id >= first && !rigid.exists(id)):
                bind(id,NumberType);
            case [ListType(x),ListType(y)]: seedNumericContext(x,y,first,anchored);
            case [RecordType(_,_),RecordType(_,_)]: 
                final a = row(inferred);
                final b = row(expected);
                for (key => value in a.fields) if (b.fields.exists(key))
                    seedNumericContext(value,b.fields.get(key),first,anchored);
            default:
                final a = nominalArguments(inferred);
                final b = nominalArguments(expected);
                if (a != null && b != null && a.length == b.length
                    && nominalName(inferred) == nominalName(expected))
                    for (i in 0...a.length) seedNumericContext(a[i],b[i],first,true);
        }
    }

    function inferCall(type:Type,args:Array<Expr>,scope:Map<String,LocalScheme>,first:Int,?context:Type):Type {
        switch (prune(type)) {
            case FunctionType(parameters,result) if (parameters.length == args.length):
                if (context != null) seedNumericContext(result,context,first);
                return call(type,[for (i in 0...args.length) infer(args[i],scope,parameters[i])]);
            default: return call(type,[for (arg in args) infer(arg,scope)]);
        }
    }

    function call(type:Type,args:Array<Type>):Type {
        switch (prune(type)) {
            case FunctionType(parameters,result):
                if (parameters.length != args.length) fail("function arity mismatch");
                constrainNumericArguments(parameters,args);
                for (i in 0...args.length) accept(parameters[i],args[i]);
                return result;
            default:
                final result = fresh();
                unify(type,FunctionType(args,result));
                return result;
        }
    }

    // A transition requires a state owner; root render has no owner. The
    // constraint follows inference variables through reusable components.
    function requireGuiState(type:Type):Void {
        switch (prune(type)) {
            case Variable(id):
                if (rigid.exists(id)) fail("Explicit type parameter does not guarantee a GUI state owner");
                guiState.set(id,true);
            case OpaqueType(name,_) if (name == "#GUI.NoState"):
                fail("GUI binding requires a state owner");
            default:
        }
    }

    // A closed built-in predicate, not a runtime typeclass dictionary.
    // Unification may solve it now or propagate it to another variable.
    function requireScalarEq(type:Type):Void {
        switch (visibility.reveal(prune(type),moduleOwner)) {
            case NamedType(_,base) | RefinedType(base,_) | TextRefinedType(base,_): requireScalarEq(base);
            case GrammarRefinedType(_,_): requireScalarEq(TextType);
            case IntegerType | NumberType | TextType | BooleanType:
            case Variable(id):
                if (rigid.exists(id)) fail("Explicit type parameter does not guarantee scalar equality");
                if (lacks.exists(id)) fail("scalar equality cannot constrain a record row");
                scalarEq.set(id,true);
            default: fail("ScalarEq requires Number, Text or Boolean, got " + show(type));
        }
    }

    // Scalar comparison compatibility is not type identity. Only the two
    // primitive numeric types share this domain; do not erase nominal
    // identities or widen a unification variable.
    function comparableScalars(left:Type,right:Type):Void {
        switch [prune(left),prune(right)] {
            case [IntegerType,NumberType] | [NumberType,IntegerType]:
            default:
                unify(left,right);
        }
        requireScalarEq(left);
    }

    function binary(symbol:String,left:Type,right:Type):Type {
        if (symbol == "AND" || symbol == "OR") {
            accept(BooleanType,left);
            accept(BooleanType,right);
            return BooleanType;
        }
        if (symbol == "==" || symbol == "!=") {
            comparableScalars(left,right);
            return BooleanType;
        }
        accept(NumberType,left);
        accept(NumberType,right);
        return ["<",">","<=",">="].indexOf(symbol) >= 0 ? BooleanType : NumberType;
    }

    function selectorCall(selector:String,args:Array<Type>):Type {
        final item = fresh();
        final result = fresh();
        switch (selector) {
            case "length of:":
                unify(ListType(item),collectionInput(args[0])); return IntegerType;
            case "any:satisfies:" | "all:satisfy:":
                unify(ListType(item),collectionInput(args[0])); acceptNumericShape(FunctionType([item],BooleanType),args[1]); return BooleanType;
            case "index:by:":
                final key = fresh();
                unify(ListType(item),collectionInput(args[0]));
                acceptNumericShape(FunctionType([item],key),args[1]);
                // Resolve the projection's result before checking its Text base.
                // Keep a concrete nominal key rather than erasing it to Text.
                accept(TextType,key);
                return FunctionType([key],ListType(item));
            case "append:to:":
                unify(ListType(item),collectionInput(args[1]));
                return ListType(joinResults([item,args[0]],null,item));
            case "map:with:" | "collect:with:":
                unify(ListType(item),collectionInput(args[0])); acceptNumericShape(FunctionType([item],result),args[1]); return ListType(result);
            case "filter:with:" | "select:with:" | "select:if:" | "remove:if:":
                unify(ListType(item),collectionInput(args[0])); acceptNumericShape(FunctionType([item],BooleanType),args[1]); return ListType(item);
            case "fold:with:from:":
                unify(ListType(item),collectionInput(args[0]));
                // The seed and every returned accumulator must be accepted by
                // the callback's first parameter. A wider return alone is unsafe.
                switch (prune(args[1])) {
                    case FunctionType(parameters,returned) if (parameters.length == 2):
                        constrainNumericArguments([parameters[0],parameters[0]],[args[2],returned]);
                        acceptNumericShape(parameters[0],args[2]);
                        acceptNumericShape(parameters[1],item);
                        acceptNumericShape(parameters[0],returned);
                        return parameters[0];
                    default:
                        unify(result,args[2]);
                        unify(FunctionType([result,item],result),args[1]);
                        return result;
                }
            case "update:with:":
                return updateRecord(args[0],args[1]);
            default: return call(declaration(selector),args);
        }
    }

    // Closed patches only. For an unknown/open base, replacing an unknown
    // field requires that field to exist. A field known absent may be added.
    // No deferred overwrite constraints or optional row fields are invented.
    function updateRecord(base:Type,patch:Type):Type {
        switch (prune(patch)) {
            case RecordType(_,_):
            default: return fail("record update requires a known closed patch");
        }
        final changes = row(patch);
        if (changes.tail != null) return fail("record update requires a known closed patch");
        // Optional schemas permit updates only to their declared fields.
        // Preserve the original type and nominal brand; the native operation
        // already copies the record. No narrowing of presence is claimed.
        switch (representation(base)) {
            case OptionalRecordType(required,optional):
                final keys = [for (key in changes.fields.keys()) key];
                keys.sort(Reflect.compare);
                for (key in keys) {
                    final expected = required.exists(key) ? required.get(key) : optional.get(key);
                    if (expected == null) return fail("unknown record field " + key);
                    acceptNumericShape(expected,changes.fields.get(key));
                }
                return base;
            default:
        }
        switch (prune(base)) {
            case Variable(_): unify(base,recordType(new Map<String,Type>(),fresh()));
            case RecordType(_,_):
            default: return fail("record update requires a record base");
        }
        final original = row(base);
        if (original.tail != null) {
            for (key in changes.fields.keys()) {
                if (!original.fields.exists(key)) {
                    final current = row(base);
                    if (current.fields.exists(key)) continue;
                    final absent = switch (current.tail == null ? null : prune(current.tail)) {
                        case Variable(id): lacks.exists(id) && lacks.get(id).exists(key);
                        case null: true;
                        default: false;
                    };
                    if (!absent) projection(base,key);
                }
            }
        }
        final updated = row(base);
        for (key => value in changes.fields) updated.fields.set(key,value);
        return recordType(updated.fields,updated.tail);
    }

    function operand(expr:Expr,scope:Map<String,LocalScheme>,holes:Array<Type>):Type {
        return switch (expr) {
            case Placeholder: final type = fresh(); holes.push(type); type;
            default: infer(expr,scope);
        };
    }

    function unifyAt(a:Type,b:Type,expr:Expr):Void {
        final previous = origin;
        final anchor = origins.get(expr);
        if (anchor != null) origin = anchor;
        unify(a,b);
        origin = previous;
    }

    // Facts are lexical and branch-local. A copy of the binding, rather than
    // mutation of its type or shared scheme, prevents leaks across siblings
    // and across shadowing bindings.
    function branchScope(condition:Expr,truth:Bool,scope:Map<String,LocalScheme>):Map<String,LocalScheme> {
        return switch (condition) {
            case Binary("AND",left,right) if (truth):
                branchScope(right,true,branchScope(left,true,scope));
            case Binary("OR",left,right) if (!truth):
                branchScope(right,false,branchScope(left,false,scope));
            case Conditional(inner,BooleanLiteral(false),BooleanLiteral(true)):
                branchScope(inner,!truth,scope);
            case Binary(op,Name(name),Numeric(value)):
                narrowComparison(name,op,value,truth,scope);
            case Binary(op,Numeric(value),Name(name)):
                final reversed = switch (op) {
                    case ">": "<";
                    case ">=": "<=";
                    case "<": ">";
                    case "<=": ">=";
                    default: op;
                };
                narrowComparison(name,reversed,value,truth,scope);
            default: scope;
        };
    }

    function narrowComparison(name:String,op:String,value:String,truth:Bool,scope:Map<String,LocalScheme>):Map<String,LocalScheme> {
        if ([">",">=","<","<="].indexOf(op) < 0 || !scope.exists(name)) return scope;
        final binding = scope.get(name);
        final type = prune(binding.type);
        final previous = binding.narrowed == null ? NumericRange.ofType(type) : binding.narrowed;
        final point = NumericRange.literal(value);
        if (previous == null || point == null) return scope;
        // The complement of a comparison is not valid for NaN. Only use
        // false-branch complements when the prior facts establish finiteness.
        if (!truth && !previous.portable()) return scope;
        final comparison = truth ? op : switch (op) {
            case ">": "<=";
            case ">=": "<";
            case "<": ">=";
            default: ">";
        };
        var narrowed = previous.intersect(NumericRange.comparison(comparison,point.low));
        if (NumericRange.integerType(type)) narrowed = narrowed.integerHull();
        // Still check unreachable branches normally: no bottom-type rules yet.
        if (narrowed.empty()) return scope;
        final inner = scope.copy();
        inner.set(name,{type:binding.type,quantified:binding.quantified,narrowed:narrowed,present:binding.present,textChoices:binding.textChoices,length:binding.length});
        return inner;
    }

    // No speculation across calls, host results or module boundaries. A
    // conditional retains only the facts shared by both alternatives.
    function recordPresence(expr:Expr,scope:Map<String,LocalScheme>):Null<Array<String>> {
        return switch (expr) {
            case Record(keys,_): keys.copy();
            case Name(name):
                if (scope.exists(name)) scope.get(name).present;
                else if (definitions.exists(name) && definitions.get(name).modulePath == moduleOwner) globalPresence.get(name);
                else null;
            case Call("update:with:",args) if (args.length == 2):
                final base = presentFields.get(args[0]);
                final patch = presentFields.get(args[1]);
                final fields = base == null ? [] : base.copy();
                if (patch != null) for (key in patch) if (fields.indexOf(key) < 0) fields.push(key);
                fields;
            case Conditional(_,yes,no):
                final a = presentFields.get(yes);
                final b = presentFields.get(no);
                a == null || b == null ? null : [for (key in a) if (b.indexOf(key) >= 0) key];
            case Steps(items) if (items.length > 0): presentFields.get(items[items.length-1]);
            default: null;
        };
    }

    // A type annotation alone is not evidence that a native caller really
    // supplied a record with this own key. New required-field optimizations
    // use only fresh allocations, not host results or arbitrary aliases.
    static function freshRecordKeys(expr:Expr):Null<Array<String>> {
        return switch (expr) {
            case Record(keys,_): keys;
            case Conditional(_,yes,no):
                final a = freshRecordKeys(yes);
                final b = freshRecordKeys(no);
                a == null || b == null ? null : [for (key in a) if (b.indexOf(key) >= 0) key];
            case Steps(items) if (items.length > 0):
                freshRecordKeys(items[items.length-1]);
            default: null;
        };
    }

    // One straight-line step after a fresh local binding. No intervening
    // unknown effect, alias, closure invocation or sibling evaluation.
    function markAdjacentProjection(expr:Expr,name:Null<String>,keys:Null<Array<String>>):Void {
        if (provenPresence == null || name == null || keys == null) return;
        final candidate = switch (expr) {
            case Local(_,value): value;
            default: expr;
        };
        switch (candidate) {
            case FieldGet(Name(receiver),key) if (receiver == name && keys.indexOf(key) >= 0):
                provenPresence.set(candidate,true);
            default:
        }
    }

    function knownPresent(receiver:Expr,key:String):Bool {
        final fields = presentFields.get(receiver);
        return fields != null && fields.indexOf(key) >= 0;
    }

    function infer(expr:Expr,scope:Map<String,LocalScheme>,?context:Type):Type {
        final previous = origin;
        final anchor = origins.get(expr);
        if (anchor != null) origin = anchor;
        if (scopeLine >= 0 && anchor != null && anchor.file == null
            && anchor.line == scopeLine && anchor.column == scopeColumn) switch (expr) {
            case Name(_) | Numeric(_) | Text(_) | BooleanLiteral(_):
                inspectedScope = scope.copy();
                inspectedOwner = moduleOwner;
            default:
        }
        final type:Type = inferNode(expr,scope,context);
        if (collectSourceTypes && anchor != null && anchor.file == null) {
            final kind = switch (expr) {
                case Name(_) | HostRef(_): "reference";
                case FieldGet(_,_) | OptionalFieldGet(_,_,_): "field";
                case Call(_,_) | HostCall(_,_): "call-result";
                case Section(_,_) | HostSection(_,_): "section";
                case Numeric(_) | Text(_) | BooleanLiteral(_): "literal";
                case Binary(_,_,_): "binary-result";
                default: "expression";
            };
            sourceTypes.push({anchor:anchor,type:type,owner:moduleOwner,kind:kind});
        }
        final texts:Null<TextChoices> = switch (expr) {
            case Text(value): new TextChoices([value]);
            case Name(name):
                if (scope.exists(name)) scope.get(name).textChoices;
                else if (definitions.exists(name) && definitions.get(name).modulePath == moduleOwner) globalTextFacts.get(name);
                else null;
            case Conditional(_,yes,no):
                final a = textFacts.get(yes);
                final b = textFacts.get(no);
                a == null || b == null ? null : a.union(b);
            case Steps(items) if (items.length > 0): textFacts.get(items[items.length-1]);
            default: null;
        };
        final knownTexts = texts == null ? TextChoices.ofType(visibility.reveal(prune(type),moduleOwner)) : texts;
        if (knownTexts != null) textFacts.set(expr,knownTexts);
        final length:Null<NumericRange> = switch (expr) {
            case Sequence(items): ListLengths.exact(items.length);
            case Name(name):
                if (scope.exists(name)) scope.get(name).length;
                else if (definitions.exists(name) && definitions.get(name).modulePath == moduleOwner) globalLengths.get(name);
                else null;
            case Conditional(_,yes,no):
                final a = lengthFacts.get(yes);
                final b = lengthFacts.get(no);
                a == null || b == null ? null : new NumericRange(Math.min(a.low,b.low),Math.max(a.high,b.high),true,true);
            case Steps(items) if (items.length > 0): lengthFacts.get(items[items.length-1]);
            // Only native collection selectors preserve these cardinality facts.
            case Call("append:to:",args) if (args.length == 2):
                final prior = lengthFacts.get(args[1]);
                prior == null ? null : new NumericRange(prior.low+1,prior.high+1,true,true);
            case Call(selector,args) if (args.length == 2 && ["collect:with:","map:with:"].indexOf(selector) >= 0 && host.selectors.indexOf(selector) < 0):
                lengthFacts.get(args[0]);
            case Call(selector,args) if (args.length == 2 && ["select:with:","select:if:","filter:with:"].indexOf(selector) >= 0 && host.selectors.indexOf(selector) < 0):
                final prior = lengthFacts.get(args[0]);
                prior == null ? null : new NumericRange(0,prior.high,true,true);
            default: null;
        };
        final declaredLength = ListLengths.ofType(visibility.reveal(prune(type),moduleOwner));
        final knownLength = length == null ? declaredLength : length.intersect(ListLengths.domain());
        if (knownLength != null && !knownLength.empty()) lengthFacts.set(expr,knownLength);
        final presence = recordPresence(expr,scope);
        if (presence != null && presence.length > 0) presentFields.set(expr,presence);
        final fact:Null<NumericRange> = switch (expr) {
            case Numeric(value): ranges.exists(expr) ? ranges.get(expr) : NumericRange.literal(value);
            case Call("length of:",args) if (args.length == 1):
                final length = lengthFacts.get(args[0]);
                length == null ? ListLengths.domain() : length;
            case Name(name) if (scope.exists(name) && scope.get(name).narrowed != null):
                final narrowed = scope.get(name).narrowed;
                narrowed.portable() ? narrowed : null;
            case Name(name) if (!scope.exists(name) && definitions.exists(name)
                && definitions.get(name).modulePath == moduleOwner && globalIntegerRanges.exists(name)):
                globalIntegerRanges.get(name);
            case Steps(items) if (items.length > 0):
                ranges.get(items[items.length-1]);
            case Conditional(_,yes,no):
                final a = ranges.get(yes);
                final b = ranges.get(no);
                a == null || b == null ? null : new NumericRange(Math.min(a.low,b.low),Math.max(a.high,b.high),true,true);
            case Binary(symbol,left,right):
                final a = ranges.get(left);
                final b = ranges.get(right);
                ranges.exists(expr) ? ranges.get(expr) : a == null || b == null ? null : NumericRange.arithmetic(symbol,a,b);
            default:
                final known = NumericRange.ofType(prune(type));
                known != null && known.portable() ? known : null;
        };
        if (fact == null) {
            final observation:Null<NumericRange> = switch (expr) {
                case Numeric(value): NumericRange.literalBounds(value);
                case Binary(symbol,left,right):
                    final a = ranges.get(left);
                    final b = ranges.get(right);
                    a == null || b == null ? null : NumericRange.arithmeticBounds(symbol,a,b);
                default: null;
            };
            if (observation != null && !observation.portable()) wideObservations.set(expr,observation);
        }
        if (fact != null) {
            ranges.set(expr,fact);
            final integral = NumericRange.integerType(prune(type)) || switch (expr) {
                case Numeric(value): NumericRange.integralLiteral(value);
                case Steps(items) if (items.length > 0): integers.exists(items[items.length-1]);
                case Conditional(_,yes,no): integers.exists(yes) && integers.exists(no);
                case Binary(symbol,left,right):
                    integers.exists(left) && integers.exists(right)
                    && NumericRange.integralArithmetic(symbol,ranges.get(left),ranges.get(right),fact);
                default: false;
            };
            if (integral) integers.set(expr,true);
        }
        origin = previous;
        return type;
    }

    // A failed child keeps its own anchor in the exception. A successful
    // child restores the enclosing operator/call before unification.
    function checkValidationInput(actual:Type,required:Type):Void {
        switch (representation(actual)) {
            case OpaqueType(name,_): fail("Cannot validate opaque representation " + name);
            default:
        }
        if (ListLengths.ofType(required) != null) {
            // Validation checks length only: item compatibility must already be proven.
            switch (representation(required)) {
                case ListType(item): acceptNumericShape(ListType(item),representation(actual));
                default: fail("Expected list cardinality validation type");
            }
        }
        // Even a Text or Boolean input may fail normally. Do not rebrand siblings.
        final identity = nominalName(actual);
        final destination = nominalName(required);
        if (identity != null && destination != null
            && !ancestor(actual,destination) && !ancestor(required,identity))
            fail("Cannot validate unrelated nominal types");
    }

    function validationResult(handler:Expr,parameter:Type,scope:Map<String,LocalScheme>):Type {
        return switch (handler) {
            case Block(parameters,body):
                if (origins.annotations(handler) != null)
                    fail("Validation handler parameters are typed by the validation");
                final inner = scope.copy();
                inner.set(parameters[0],mono(parameter));
                infer(body,inner);
            default: fail("Expected validation handler");
        };
    }

    function matchResult(expr:Expr,input:Type,tags:Array<String>,handlers:Array<Expr>,scope:Map<String,LocalScheme>):Type {
        return switch (visibility.view(TypeTemplates.unfold(representation(input)),moduleOwner,prune)) {
            case SumType(name,alternatives,arguments):
                for (tag in tags) if (!alternatives.exists(tag))
                    fail("Unknown match alternative " + tag + " for " + name);
                final missing = [for (tag in alternatives.keys()) if (tags.indexOf(tag) < 0) tag];
                missing.sort(Reflect.compare);
                if (missing.length > 0) fail("Non-exhaustive match for " + name + ": missing " + missing.join(", "));
                if (scalarMatches != null && scalarEncodings.exists(name)) {
                    final codes = scalarEncodings.get(name);
                    scalarMatches.set(expr,[for (tag in tags) codes.get(tag)]);
                }
                final result = fresh();
                final results:Array<Type> = [];
                for (i in 0...tags.length) {
                    final handler = handlers[i];
                    final expected = alternatives.get(tags[i]);
                    switch (handler) {
                        case Block(parameters,body):
                            if (parameters.length != (expected == null ? 0 : 1))
                                fail("Wrong match handler arity for " + tags[i]);
                            if (origins.annotations(handler) != null)
                                fail("Match handler parameters are typed by the alternative");
                            final inner = scope.copy();
                            if (expected != null) inner.set(parameters[0],mono(expected));
                            results.push(infer(body,inner));
                        default: fail("Expected match handler");
                    }
                }
                joinResults(results,handlers,result);
            default: fail("Match requires a known sum type; annotate the scrutinee if necessary");
        };
    }

    // Check known fields without pretending that an open row or a computed
    // value is a proof of the complete host style contract.
    function checkGuiStyle(layer:Expr,scope:Map<String,LocalScheme>):Void {
        final actual = representation(infer(layer,scope));
        unifyAt(RecordType(new Map<String,Type>(),fresh()),actual,layer);
        final fields = row(actual).fields;
        final keys = [for (key in fields.keys()) key];
        keys.sort(Reflect.compare);
        final previous = origin;
        for (key in keys) {
            final value:Null<Expr> = switch (layer) {
                case Record(names,values):
                    final index = names.indexOf(key);
                    index < 0 ? null : values[index];
                default: null;
            };
            final anchor = origins.get(value == null ? layer : value);
            if (anchor != null) origin = anchor;
            final rule = GuiStyleRules.get(key);
            if (rule == null) fail("Unsupported style property: " + key);
            final field = fields.get(key);
            final numeric = ScalarRules.allowsNumber(rule);
            final textual = ScalarRules.allowsText(rule);
            if (numeric && textual) {
                // Size has two native representations. Do not invent a union
                // or constrain an unresolved variable to just one of them.
                switch (representation(field)) {
                    case NumberType | IntegerType | TextType | Variable(_):
                    default: fail("Invalid style type for " + key + ": expected Number or Text");
                }
            } else {
                accept(numeric ? NumberType : TextType,field);
            }
            if (value != null) {
                final valid = switch (value) {
                    case Text(text): ScalarRules.textAllowed(rule,text);
                    case Numeric(number): ScalarRules.numberAllowed(rule,Std.parseFloat(number));
                    default:
                        final fact = ranges.get(value);
                        fact == null || fact.low != fact.high || ScalarRules.numberAllowed(rule,fact.low);
                };
                if (!valid) fail("Invalid style value for " + key);
            }
        }
        origin = previous;
    }

    // Reuse numeric facts already established by inference. Unknown values
    // are deliberately not treated as proofs; the host still validates them.
    function guiNumber(expr:Expr):Null<Float> {
        return switch (expr) {
            case Numeric(value): Std.parseFloat(value);
            default:
                final fact = ranges.get(expr);
                fact != null && fact.low == fact.high && fact.lowClosed && fact.highClosed ? fact.low : null;
        };
    }

    function guiFailure(message:String,expr:Expr):Void {
        final anchor = origins.get(expr);
        if (anchor != null) origin = anchor;
        fail(message);
    }

    function checkGuiWidget(selector:String,args:Array<Expr>,types:Array<Type>):Void {
        final previous = origin;
        switch (selector) {
            case "grid:children:":
                final count = guiNumber(args[0]);
                if (count != null && (!Math.isFinite(count) || count < 1 || count > 6 || Math.floor(count) != count))
                    guiFailure("grid.columns must be an integer from 1 to 6",args[0]);
            case "keyed:view:":
                switch (representation(types[0])) {
                    case NumberType | IntegerType | TextType | Variable(_):
                    default: guiFailure("Identity key must be a nonempty string or safe integer",args[0]);
                }
                switch (args[0]) {
                    case Text(value):
                        if (value.length == 0) guiFailure("Identity key must be a nonempty string or safe integer",args[0]);
                    default:
                        final number = guiNumber(args[0]);
                        if (number != null && (!Math.isFinite(number) || Math.abs(number) > 9007199254740991.0 || Math.ffloor(number) != number))
                            guiFailure("Identity key must be a nonempty string or safe integer",args[0]);
                }
            case "choose:value:options:update:":
                switch (args[2]) {
                    case Sequence(options):
                        final known = new Map<String,Bool>();
                        var complete = true;
                        for (option in options) switch (option) {
                            case Text(value):
                                if (known.exists(value)) guiFailure("Duplicate select option: " + value,option);
                                known.set(value,true);
                            default: complete = false;
                        }
                        if (options.length == 0) guiFailure("Select requires at least one option",args[2]);
                        if (complete) switch (args[1]) {
                            case Text(value):
                                if (!known.exists(value)) guiFailure("Select value is not in options: " + value,args[1]);
                            default:
                        }
                    default:
                }
            default:
        }
        origin = previous;
    }

    function inferNode(expr:Expr,scope:Map<String,LocalScheme>,?context:Type):Type {
        return switch (expr) {
            case Numeric(value):
                final fact = NumericRange.literal(value);
                if (fact != null) ranges.set(expr,fact);
                fact != null && value.indexOf(".") < 0 && NumericRange.integralLiteral(value) ? IntegerType : NumberType;
            case Text(_): TextType;
            case BooleanLiteral(_): BooleanType;
            case Name(name):
                if (scope.exists(name)) {
                    final binding = scope.get(name);
                    instantiate(binding.type,null,binding.quantified);
                } else declaration(name);
            case HostRef(name): hostType(name);
            case HostCall(name,args):
                final first = nextId;
                inferCall(hostType(name),args,scope,first,context);
            case HostSection(name,args):
                final holes:Array<Type> = [];
                final result = call(hostType(name),[for (arg in args) operand(arg,scope,holes)]);
                FunctionType(holes,result);
            case FieldGet(record,key):
                final receiver = infer(record,scope);
                final freshKeys = freshRecordKeys(record);
                if (provenPresence != null && freshKeys != null && freshKeys.indexOf(key) >= 0)
                    provenPresence.set(expr,true);
                switch (representation(receiver)) {
                    case OptionalRecordType(_,optional) if (optional.exists(key) && knownPresent(record,key)):
                        if (provenPresence != null) provenPresence.set(expr,true);
                        optional.get(key);
                    default: projection(receiver,key);
                }
            case OptionalFieldGet(record,key,option):
                final receiver = representation(infer(record,scope));
                final field = switch (receiver) {
                    case OptionalRecordType(_,optional) if (optional.exists(key)): optional.get(key);
                    default: fail("Safe field access requires a declared optional field: " + key);
                };
                // Reuse the lexically visible nominal Option template.
                if (knownPresent(record,key) && provenPresence != null) provenPresence.set(expr,true);
                final result = TypeTemplates.apply(option,[field]);
                visibility.view(result,moduleOwner,prune);
            case FieldAccessor(key) | FieldSection(key):
                final record = fresh();
                FunctionType([record],projection(record,key));
            case Match(input,tags,handlers): matchResult(expr,infer(input,scope),tags,handlers,scope);
            case Variant(template,tag,payload):
                final sum = instantiate(template);
                switch (sum) {
                    case SumType(_,alternatives,_):
                        if (!alternatives.exists(tag)) fail("Unknown sum constructor " + tag);
                        final expected = alternatives.get(tag);
                        if (expected != null && payload != null) accept(expected,infer(payload,scope));
                        else if (expected != null || payload != null) fail("Sum constructor payload mismatch");
                    default: fail("Expected sum type");
                }
                sum;
            case ValidateResult(value,required,result):
                checkValidationInput(infer(value,scope),required);
                result;
            case Validate(value,required,success,failure):
                checkValidationInput(infer(value,scope),required);
                final accepted = validationResult(success,required,scope);
                final rejected = validationResult(failure,TextType,scope);
                joinResults([accepted,rejected],[success,failure],accepted);
            case Conditional(condition,yes,no):
                unifyAt(BooleanType,infer(condition,scope),condition);
                final a = infer(yes,branchScope(condition,true,scope),context);
                final b = infer(no,branchScope(condition,false,scope),context);
                joinResults([a,b],[yes,no],a);
            case Sequence(items):
                final item = fresh();
                final expected = context == null ? null : switch (representation(context)) {
                    case ListType(element): element;
                    default: null;
                };
                ListType(joinResults([for (e in items) infer(e,scope,expected)],items,item));
            case Record(keys,values):
                final fields:Null<Map<String,Type>> = context == null ? null : switch (representation(context)) {
                    case RecordType(_,_): row(representation(context)).fields;
                    case StructuralType(_,required): required;
                    case OptionalRecordType(required,optional):
                        final all = required.copy();
                        for (key => value in optional) all.set(key,value);
                        all;
                    default: null;
                };
                RecordType([for (i in 0...keys.length) keys[i] => infer(values[i],scope,fields == null ? null : fields.get(keys[i]))],null);
            case Block(parameters,body):
                final inner = scope.copy();
                final annotations = origins.annotations(expr);
                final args:Array<Type> = [for (i in 0...parameters.length)
                    annotations != null && annotations[i] != null ? annotations[i] : fresh()];
                for (i in 0...args.length) inner.set(parameters[i],mono(args[i]));
                FunctionType(args,infer(body,inner));
            case Steps(items):
                final inner = scope.copy();
                var result:Type = fresh();
                var adjacentName:Null<String> = null;
                var adjacentKeys:Null<Array<String>> = null;
                for (e in items) {
                    // The preceding statement completed before this one begins.
                    markAdjacentProjection(e,adjacentName,adjacentKeys);
                    adjacentName = null;
                    adjacentKeys = null;
                    switch (e) {
                    case Local(name,value):
                        final annotations = origins.annotations(e);
                        final type = infer(value,inner,annotations == null ? null : annotations[0]);
                        if (annotations != null) {
                            final previous = origin;
                            final anchor = origins.get(e);
                            if (anchor != null) origin = anchor;
                            constructAnnotated(annotations[0],type,value);
                            origin = previous;
                            final scheme = mono(annotations[0],presentFields.get(value),textFacts.get(value),lengthFacts.get(value));
                            scheme.narrowed = integerBindingRange(annotations[0],value);
                            inner.set(name,scheme);
                        } else inner.set(name,localScheme(value,type,inner));
                        final freshKeys = freshRecordKeys(value);
                        if (freshKeys != null) {
                            adjacentName = name;
                            adjacentKeys = freshKeys;
                        }
                    default: result = infer(e,inner);
                    }
                }
                result;
            case Local(_,_) | Placeholder: fail("unexpected expression");
            case Binary(symbol,left,right):
                final a = infer(left,scope);
                final b = infer(right,scope);
                final result = binary(symbol,a,b);
                if (comparisons != null && (symbol == "==" || symbol == "!="))
                    comparisonInputs.push({expr:expr,type:a,owner:moduleOwner});
                if (result == NumberType && NumericRange.integerType(prune(a)) && NumericRange.integerType(prune(b))) {
                    final x = ranges.get(left);
                    final y = ranges.get(right);
                    final fact = x == null || y == null ? null : NumericRange.arithmetic(symbol,x,y);
                    if (fact != null) ranges.set(expr,fact);
                    fact != null && NumericRange.integralArithmetic(symbol,x,y,fact) ? IntegerType : result;
                } else result;
            case OperatorSection(symbol,left,right):
                final holes:Array<Type> = [];
                final a = operand(left,scope,holes);
                final b = operand(right,scope,holes);
                final result = binary(symbol,a,b);
                if (comparisons != null && (symbol == "==" || symbol == "!="))
                    comparisonInputs.push({expr:expr,type:a,owner:moduleOwner});
                FunctionType(holes,result);
            case Call(selector,args) if (selector == "styled:with:" && args.length == 2
                && definitions.exists(selector) && definitions.get(selector).guiPrimitive):
                switch (args[1]) {
                    case Sequence(layers):
                        // The verified GUI consumer accepts independent records.
                        // Contextual checking here leaves ordinary list inference
                        // homogeneous and does not change the emitted AST.
                        final view = infer(args[0],scope);
                        if (!GuiStyleRules.layerCountAllowed(layers.length)) guiFailure("styled.styles must be a bounded sequence (max " + GuiStyleRules.layerLimit() + ")",args[1]);
                        for (layer in layers) checkGuiStyle(layer,scope);
                        selectorCall(selector,[view,ListType(fresh())]);
                    default: selectorCall(selector,[for (arg in args) infer(arg,scope)]);
                }
            case Call(selector,args):
                // Core collection selectors retain their existing specialized
                // inference. Ordinary selectors share the contextual call path.
                switch (selector) {
                    case "length of:" | "any:satisfies:" | "all:satisfy:" | "index:by:"
                        | "append:to:" | "map:with:" | "collect:with:" | "filter:with:"
                        | "select:with:" | "select:if:" | "remove:if:" | "fold:with:from:" | "update:with:":
                        selectorCall(selector,[for (arg in args) infer(arg,scope)]);
                    default:
                        final first = nextId;
                        final signature = declaration(selector);
                        switch (prune(signature)) {
                            case FunctionType(parameters,result) if (parameters.length == args.length):
                                if (context != null) seedNumericContext(result,context,first);
                                final types = [for (i in 0...args.length) infer(args[i],scope,parameters[i])];
                                final answer = call(signature,types);
                                if (definitions.exists(selector) && definitions.get(selector).guiPrimitive)
                                    checkGuiWidget(selector,args,types);
                                answer;
                            default: call(signature,[for (arg in args) infer(arg,scope)]);
                        }
                }
            case Section(selector,args):
                final holes:Array<Type> = [];
                final result = selectorCall(selector,[for (arg in args) operand(arg,scope,holes)]);
                FunctionType(holes,result);
            case Apply(callee,arg):
                final first = nextId;
                inferCall(infer(callee,scope),arg == null ? [] : [arg],scope,first,context);
        };
    }

    // Canonical, JSON-compatible representation, independent of pretty printing.
    // Variable ids are allocated in traversal order, scoped to one signature.
    // Public type templates, including unused exported declarations, use the
    // same schema and opacity rules as checked value/selector signatures.
    public function publicSchema(type:Type):Dynamic return describe(visibility.view(type,null,prune));

    // Preserve declared slot order, including unused or reordered parameters.
    public function publicAliasSchema(alias:mira.syntax.AliasTemplate):Dynamic {
        final slots = new Map<Int,Int>();
        for (i in 0...alias.arity) slots.set(-i-1,i);
        return describe(visibility.view(alias.body,null,prune),slots);
    }

    function describe(type:Type, ?ids:Map<Int,Int>):Dynamic {
        final seen = ids == null ? new Map<Int,Int>() : ids;
        return switch (prune(type)) {
            case SumReference(name,_,arguments):
                {kind:"SumReference",name:name,arguments:[for (arg in arguments) describe(arg,seen)]};
            case SumType(name,alternatives,arguments):
                final tags = [for (tag in alternatives.keys()) tag];
                tags.sort(Reflect.compare);
                final schema:Dynamic = {kind:"Sum",name:name,alternatives:[for (tag in tags) {
                    tag:tag,payload:alternatives.get(tag) == null ? null : describe(alternatives.get(tag),seen)
                }]};
                if (arguments.length > 0) Reflect.setField(schema,"arguments",[for (arg in arguments) describe(arg,seen)]);
                if (scalarEncodings.exists(name)) {
                    final codes = scalarEncodings.get(name);
                    // ABI belongs to the canonical type, not to an import alias.
                    // The opaque view never enters this branch outside its owner.
                    Reflect.setField(schema,"representation",{
                        kind:Lambda.exists(codes,code -> switch(code) { case Payload(_): true; default: false; }) ? "Native" : "Scalar",
                        cases:[for (tag in tags) {
                            final row:Dynamic = {tag:tag};
                            switch (codes.get(tag)) {
                                case Literal(Text(value)): Reflect.setField(row,"value",value);
                                case Literal(Numeric(value)): Reflect.setField(row,"value",Std.parseFloat(value));
                                case Payload(domain): Reflect.setField(row,"domain",domain);
                                default: throw new MiraError("Missing native encoding for " + name + " / " + tag);
                            }
                            row;
                        }]
                    });
                }
                schema;
            case OpaqueType(name,args):
                final schema:Dynamic = {kind:"Opaque",name:name};
                if (args.length > 0) Reflect.setField(schema,"arguments",[for (arg in args) describe(arg,seen)]);
                schema;
            case NamedType(name,base): {kind:"Named",name:name,base:describe(base,seen)};
            case ParametricNamedType(name,base,arguments):
                {kind:"Named",name:name,arguments:[for (arg in arguments) describe(arg,seen)],base:describe(base,seen)};
            case RefinedType(base,range): {kind:"Refined",base:describe(base,seen),range:range.schema()};
            case ListRefinedType(base,length): {kind:"ListRefined",base:describe(base,seen),length:length.schema()};
            case GrammarRefinedType(_,machine): {kind:"GrammarRefined",base:{kind:"Text"},machine:machine.schema()};
            case TextRefinedType(base,choices): {kind:"TextRefined",base:describe(base,seen),choices:choices.values};
            case StructuralType(name,fields):
                final keys = [for (key in fields.keys()) key];
                keys.sort(Reflect.compare);
                {kind:"Structural",name:name,fields:[for (key in keys) {name:key,type:describe(fields.get(key),seen)}],open:true};
            case NumberType: {kind:"Number"};
            case IntegerType: {kind:"Integer"};
            case TextType: {kind:"Text"};
            case BooleanType: {kind:"Boolean"};
            case Variable(id):
                if (!seen.exists(id)) {
                    var n = 0;
                    for (_ in seen.keys()) n++;
                    seen.set(id,n);
                }
                final missing = lacks.exists(id) ? [for (key in lacks.get(id).keys()) key] : [];
                missing.sort(Reflect.compare);
                final variable:Dynamic = {kind:"Variable",id:seen.get(id),scalarEq:scalarEq.exists(id),
                    row:lacks.exists(id),lacks:missing};
                if (guiState.exists(id)) Reflect.setField(variable,"guiState",true);
                variable;
            case ListType(item): {kind:"List",item:describe(item,seen)};
            case FunctionType(args,result):
                {kind:"Function",parameters:[for (a in args) describe(a,seen)],result:describe(result,seen)};
            case OptionalRecordType(required,optional):
                final keys = [for (key in required.keys()) key].concat([for (key in optional.keys()) key]);
                keys.sort(Reflect.compare);
                {kind:"Record",fields:[for (key in keys) {
                    final field:Dynamic = {name:key,type:describe(required.exists(key) ? required.get(key) : optional.get(key),seen)};
                    if (optional.exists(key)) Reflect.setField(field,"optional",true);
                    field;
                }],tail:null};
            case RecordType(_,_):
                final r = row(type);
                final keys = [for (key in r.fields.keys()) key];
                keys.sort(Reflect.compare);
                {kind:"Record",fields:[for (key in keys) {name:key,type:describe(r.fields.get(key),seen)}],
                    tail:r.tail == null ? null : describe(r.tail,seen)};
        };
    }

    function show(type:Type):String {
        final names = new Map<Int,String>();
        final order:Array<Int> = [];
        final body = render(type,names,order);
        final predicates = [for (id in order) if (scalarEq.exists(id)) names.get(id) + ": ScalarEq"];
        for (id in order) if (guiState.exists(id)) predicates.push(names.get(id) + ": GUI state");
        return body + (predicates.length == 0 ? "" : " where " + predicates.join(", "));
    }

    function render(type:Type,names:Map<Int,String>,order:Array<Int>):String {
        return switch (prune(type)) {
            case NamedType(name,_): name;
            case OpaqueType(name,args): name + (args.length == 0 ? "" : " (" + [for (arg in args) render(arg,names,order)].join(", ") + ")");
            case ParametricNamedType(name,_,arguments): name + " (" + [for (arg in arguments) render(arg,names,order)].join(", ") + ")";
            case SumType(name,_,arguments) | SumReference(name,_,arguments): name + (arguments.length == 0 ? "" : " (" + [for (arg in arguments) render(arg,names,order)].join(", ") + ")");
            case RefinedType(base,range): render(base,names,order) + " where " + range.predicate();
            case ListRefinedType(base,length): render(base,names,order) + " where " + ListLengths.predicate(length);
            case GrammarRefinedType(name,_): "Text where matches: _, grammar: " + name;
            case TextRefinedType(base,choices): render(base,names,order) + " where " + choices.predicate();
            case StructuralType(name,_): "~ " + name;
            case NumberType: "Number";
            case IntegerType: "Integer";
            case TextType: "Text";
            case BooleanType: "Boolean";
            case Variable(id):
                if (!names.exists(id)) {
                    final n = order.length;
                    order.push(id);
                    names.set(id,"'" + String.fromCharCode(97 + n % 26) + (n < 26 ? "" : Std.string(Std.int(n / 26))));
                }
                names.get(id);
            case ListType(item): "[" + render(item,names,order) + "]";
            case FunctionType(args,result):
                "(" + [for (a in args) render(a,names,order)].join(", ") + ") -> " + render(result,names,order);
            case OptionalRecordType(required,optional):
                final keys = [for (key in required.keys()) key].concat([for (key in optional.keys()) key]);
                keys.sort(Reflect.compare);
                "{" + [for (key in keys) key + (optional.exists(key) ? "?" : "") + ": " + render(required.exists(key) ? required.get(key) : optional.get(key),names,order)].join(", ") + "}";
            case RecordType(_, _):
                final r = row(type);
                final keys = [for (key in r.fields.keys()) key];
                keys.sort(Reflect.compare);
                "{" + [for (key in keys) key + ": " + render(r.fields.get(key),names,order)].join(", ")
                    + (r.tail == null ? "" : " | " + render(r.tail,names,order)) + "}";
        };
    }
}
