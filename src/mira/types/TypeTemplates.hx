package mira.types;

// Pure substitution of declaration-local negative variable slots.
// No checker bindings are shared by different applications.
class TypeTemplates {
    public static function apply(template:Type,arguments:Array<Type>):Type {
        return switch (template) {
            case OpaqueType(_,parameters) | SumType(_,_,parameters) | SumReference(_,_,parameters) | ParametricNamedType(_,_,parameters):
                if (parameters.length != arguments.length) throw new mira.MiraError("Wrong number of type arguments");
                final slots = new Map<Int,Type>();
                for (i in 0...parameters.length) switch (parameters[i]) {
                    case Variable(id) if (id < 0): slots.set(id,arguments[i]);
                    default: throw new mira.MiraError("Expected a parametric type template");
                }
                substitute(template,slots);
            default: throw new mira.MiraError("Expected a parametric type template");
        };
    }

    // Aliases expand to ordinary types, never a new semantic Type variant.
    public static function instantiateAlias(body:Type,arguments:Array<Type>):Type {
        if (arguments.length == 0) return body;
        final slots = new Map<Int,Type>();
        for (i in 0...arguments.length) slots.set(-i-1,arguments[i]);
        return substitute(body,slots);
    }

    // Expand exactly one layer when a consumer needs the alternatives.
    public static function unfold(type:Type):Type {
        return switch (type) {
            case SumReference(name,template,arguments):
                final slots = new Map<Int,Type>();
                for (i in 0...arguments.length) slots.set(-i-1,arguments[i]);
                SumType(name,[for (tag => payload in template) tag => payload == null ? null : substitute(payload,slots)],arguments);
            default: type;
        };
    }

    static function substitute(type:Type,slots:Map<Int,Type>):Type {
        return switch (type) {
            case Variable(id) if (slots.exists(id)): slots.get(id);
            case OpaqueType(name,args): OpaqueType(name,[for (a in args) substitute(a,slots)]);
            case ListType(item): ListType(substitute(item,slots));
            case ListRefinedType(base,length): ListRefinedType(substitute(base,slots),length);
            case RecordType(fields,tail):
                RecordType([for (key => field in fields) key => substitute(field,slots)],
                    tail == null ? null : substitute(tail,slots));
            case OptionalRecordType(required,optional):
                OptionalRecordType([for (key => field in required) key => substitute(field,slots)],
                    [for (key => field in optional) key => substitute(field,slots)]);
            case ParametricNamedType(name,base,arguments):
                ParametricNamedType(name,substitute(base,slots),[for (argument in arguments) substitute(argument,slots)]);
            case SumReference(name,template,arguments):
                SumReference(name,template,[for (argument in arguments) substitute(argument,slots)]);
            case SumType(name,alternatives,arguments):
                SumType(name,[for (tag => payload in alternatives) tag => payload == null ? null : substitute(payload,slots)],
                    [for (argument in arguments) substitute(argument,slots)]);
            case FunctionType(args,result): FunctionType([for (arg in args) substitute(arg,slots)],substitute(result,slots));
            default: type;
        };
    }
}
