package mira.syntax;

import mira.lex.Token;
import mira.types.Type;

typedef NativeExternBody = {
    final code:String;
    final expression:Bool;
}

class Definition {
    public final name:String;
    public final labels:Array<String>;
    public final parameters:Array<String>;
    public final bodyTokens:Array<Token>;
    public final origin:Token;
    public final parameterOrigins:Array<Token>;
    // Exact spelling of ordinary source declarations, not synthesized constructors.
    public var nameTokens:Array<Token> = [];
    public var labelTokens:Array<Token> = [];
    public var parameterTokens:Array<Array<Token>> = [];
    public final isStatement:Bool;
    public var modulePath:Null<String> = null;
    public var isExported:Bool = false;
    public var hasPublicSignature:Bool = false;
    public var isAbstractContract:Bool = false;
    // Only the verified standard GUI source may set this compile-time marker.
    public var guiPrimitive:Bool = false;
    public var importedGlobals:Array<String> = [];
    public var typeParameters:Array<String> = [];
    public var parameterAnnotations:Array<Null<Type>> = [];
    public var resultAnnotation:Null<Type> = null;
    public var resultAnnotationOrigin:Null<Token> = null;
    public var body:Null<Expr> = null;
    // Explicit, trusted target code; not an executable Mira expression.
    public var externJs:Null<NativeExternBody> = null;
    public var externPhp:Null<NativeExternBody> = null;
    public function isExtern():Bool return externJs != null || externPhp != null;
    // Native constructor expression (literal or payload identity).
    // The logical body remains Variant, preserving nominal typing.
    public var scalarValue:Null<Expr> = null;

    public function new(
        name:String,
        labels:Array<String>,
        parameters:Array<String>,
        bodyTokens:Array<Token>,
        origin:Token,
        isStatement:Bool = false,
        ?parameterOrigins:Array<Token>
    ) {
        this.name = name;
        this.labels = labels;
        this.parameters = parameters;
        this.bodyTokens = bodyTokens;
        this.origin = origin;
        this.isStatement = isStatement;
        this.parameterOrigins = parameterOrigins == null ? [] : parameterOrigins;
    }

    // Resolved declarations share the same identity as their AST references.
    public function canonical():Definition {
        if (modulePath == null || isStatement) return this;
        final labels = this.labels.copy();
        if (isFunction()) labels[0] = mira.resolve.ModuleIdentity.qualify(modulePath,labels[0]);
        final d = new Definition(isFunction() ? name : mira.resolve.ModuleIdentity.qualify(modulePath,name),
            labels,parameters,bodyTokens,origin,isStatement,parameterOrigins);
        d.modulePath = modulePath;
        d.nameTokens = nameTokens;
        d.labelTokens = labelTokens;
        d.parameterTokens = parameterTokens;
        d.isExported = isExported;
        d.hasPublicSignature = hasPublicSignature;
        d.isAbstractContract = isAbstractContract;
        d.importedGlobals = importedGlobals;
        d.typeParameters = typeParameters;
        d.parameterAnnotations = parameterAnnotations;
        d.resultAnnotation = resultAnnotation;
        d.resultAnnotationOrigin = resultAnnotationOrigin;
        d.body = body;
        d.scalarValue = scalarValue;
        d.externJs = externJs;
        d.externPhp = externPhp;
        return d;
    }

    public function isFunction():Bool {
        return !isStatement && labels.length > 0;
    }

    public function selector():String {
        return labels.join(":") + ":";
    }
}
